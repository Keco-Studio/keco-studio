import { randomUUID } from 'node:crypto';
import {
  finalizeProjectStorage,
  reserveProjectStorage,
} from '@/lib/storageQuota';
import { createScriptStoryboard } from '@/lib/storyboard-system/storyboardService';
import {
  buildProjectFixture,
  enforceRlsDbTestRun,
  RLS_DB_TESTS_ENABLED,
  teardownProjectFixture,
  type ProjectFixture,
} from './helpers/rlsTestClient';

enforceRlsDbTestRun(
  process.env.REQUIRE_RLS_DB_TESTS === '1',
  RLS_DB_TESTS_ENABLED,
);

const validContent = {
  version: 1,
  name: 'Opening',
  directorNotes: '',
  dialogue: [],
  characters: [],
  shots: [],
  source: null,
};

(RLS_DB_TESTS_ENABLED ? describe : describe.skip)('Storyboard file persistence', () => {
  let fx: ProjectFixture;
  let storyboardId: string;
  let folderId: string;
  let scriptLibraryId: string;

  beforeAll(async () => {
    fx = await buildProjectFixture();
    storyboardId = randomUUID();
    const folder = await fx.svc
      .from('folders')
      .insert({ project_id: fx.projectId, name: `storyboards-${fx.suffix}` })
      .select('id')
      .single();
    expect(folder.error).toBeNull();
    folderId = folder.data.id;

    const sourceDocument = await fx.svc
      .from('documents')
      .insert({
        project_id: fx.projectId,
        name: `storyboard-source-${fx.suffix}`,
        content: '# Script',
        created_by: fx.owner.id,
      })
      .select('id')
      .single();
    expect(sourceDocument.error).toBeNull();
    const scriptLibrary = await fx.svc
      .from('libraries')
      .insert({
        project_id: fx.projectId,
        name: `storyboard-script-${fx.suffix}`,
        source_document_id: sourceDocument.data.id,
        document_export_type: 'script',
      })
      .select('id')
      .single();
    expect(scriptLibrary.error).toBeNull();
    scriptLibraryId = scriptLibrary.data.id;

    const inserted = await fx.editor.client.from('storyboards').insert({
      id: storyboardId,
      project_id: fx.projectId,
      folder_id: folderId,
      name: 'Opening',
      content: validContent,
      created_by: fx.editor.id,
    });
    expect(inserted.error).toBeNull();
  }, 120_000);

  afterAll(async () => {
    if (fx) await teardownProjectFixture(fx);
  });

  it('allows project members to read but hides files from outsiders', async () => {
    const viewerRead = await fx.viewer.client
      .from('storyboards')
      .select('id, revision')
      .eq('id', storyboardId)
      .single();
    expect(viewerRead.error).toBeNull();
    expect(viewerRead.data).toEqual({ id: storyboardId, revision: 1 });

    const outsiderRead = await fx.outsider.client
      .from('storyboards')
      .select('id')
      .eq('id', storyboardId);
    expect(outsiderRead.error).toBeNull();
    expect(outsiderRead.data).toEqual([]);
  });

  it('allows an editor to save with CAS and rejects a stale revision atomically', async () => {
    const changed = { ...validContent, directorNotes: 'Push in slowly' };
    const saved = await fx.editor.client.rpc('save_storyboard', {
      p_storyboard_id: storyboardId,
      p_expected_revision: 1,
      p_content: changed,
    });
    expect(saved.error).toBeNull();
    expect(saved.data.revision).toBe(2);
    expect(saved.data.content.directorNotes).toBe('Push in slowly');

    const stale = await fx.editor.client.rpc('save_storyboard', {
      p_storyboard_id: storyboardId,
      p_expected_revision: 1,
      p_content: { ...validContent, directorNotes: 'Overwrite' },
    });
    expect(stale.error?.code).toBe('SB409');

    const current = await fx.svc
      .from('storyboards')
      .select('revision, content')
      .eq('id', storyboardId)
      .single();
    expect(current.data.revision).toBe(2);
    expect(current.data.content.directorNotes).toBe('Push in slowly');
  });

  it('denies viewer writes and cross-project folder placement', async () => {
    const viewerSave = await fx.viewer.client.rpc('save_storyboard', {
      p_storyboard_id: storyboardId,
      p_expected_revision: 2,
      p_content: validContent,
    });
    expect(viewerSave.error?.code).toBe('42501');

    const other = await buildProjectFixture();
    try {
      const otherFolder = await other.svc
        .from('folders')
        .insert({ project_id: other.projectId, name: `other-${other.suffix}` })
        .select('id')
        .single();
      expect(otherFolder.error).toBeNull();
      const crossProject = await fx.svc.from('storyboards').insert({
        project_id: fx.projectId,
        folder_id: otherFolder.data.id,
        name: 'Invalid placement',
        content: validContent,
        created_by: fx.owner.id,
      });
      expect(crossProject.error?.code).toBe('23514');
    } finally {
      await teardownProjectFixture(other);
    }
  });

  it('rejects malformed aggregate content without changing the saved file', async () => {
    const bad = await fx.editor.client.rpc('save_storyboard', {
      p_storyboard_id: storyboardId,
      p_expected_revision: 2,
      p_content: { version: 1, shots: 'not-an-array' },
    });
    expect(bad.error?.code).toBe('23514');

    const current = await fx.svc
      .from('storyboards')
      .select('revision')
      .eq('id', storyboardId)
      .single();
    expect(current.data.revision).toBe(2);
  });

  it('creates one Script Storyboard across concurrent service requests', async () => {
    const content = {
      ...validContent,
      name: 'Concurrent Script board',
      source: {
        libraryId: scriptLibraryId,
        dialogueVersion: 'script-flow-concurrent',
        flowVersion: 'script-flow-concurrent',
        fingerprint: 'script-flow-concurrent',
      },
    };
    const input = {
      projectId: fx.projectId,
      folderId,
      name: content.name,
      scriptLibraryId,
      content,
    };

    const results = await Promise.all([
      createScriptStoryboard(fx.editor.client, input),
      createScriptStoryboard(fx.editor.client, input),
    ]);

    expect(results[0].storyboard.id).toBe(results[1].storyboard.id);
    expect(results.map((result) => result.reused).sort()).toEqual([false, true]);
    const stored = await fx.svc
      .from('storyboards')
      .select('id')
      .eq('project_id', fx.projectId)
      .eq('source_script_library_id', scriptLibraryId);
    expect(stored.error).toBeNull();
    expect(stored.data).toHaveLength(1);
  });

  it('atomically binds saved source metadata and rejects invalid Script sources', async () => {
    const before = await fx.svc
      .from('storyboards')
      .select('revision')
      .eq('id', storyboardId)
      .single();
    const importedContent = {
      ...validContent,
      source: {
        libraryId: scriptLibraryId,
        dialogueVersion: 'script-flow-v2',
        flowVersion: 'script-flow-v2',
        fingerprint: 'script-flow-v2',
      },
    };
    const saved = await fx.editor.client.rpc('save_storyboard', {
      p_storyboard_id: storyboardId,
      p_expected_revision: before.data.revision,
      p_content: importedContent,
    });
    expect(saved.error).toBeNull();
    expect(saved.data).toMatchObject({
      source_script_library_id: scriptLibraryId,
      source_version: 'script-flow-v2',
      source_fingerprint: 'script-flow-v2',
    });

    const nonScript = await fx.editor.client.rpc('save_storyboard', {
      p_storyboard_id: storyboardId,
      p_expected_revision: saved.data.revision,
      p_content: {
        ...importedContent,
        source: { ...importedContent.source, libraryId: fx.libraryId },
      },
    });
    expect(nonScript.error?.code).toBe('23514');

    const other = await buildProjectFixture();
    try {
      const otherDocument = await other.svc
        .from('documents')
        .insert({
          project_id: other.projectId,
          name: `other-script-${other.suffix}`,
          content: '# Other',
          created_by: other.owner.id,
        })
        .select('id')
        .single();
      const otherScript = await other.svc
        .from('libraries')
        .insert({
          project_id: other.projectId,
          name: `other-script-${other.suffix}`,
          source_document_id: otherDocument.data.id,
          document_export_type: 'script',
        })
        .select('id')
        .single();
      const crossProject = await fx.editor.client.rpc('save_storyboard', {
        p_storyboard_id: storyboardId,
        p_expected_revision: saved.data.revision,
        p_content: {
          ...importedContent,
          source: { ...importedContent.source, libraryId: otherScript.data.id },
        },
      });
      expect(crossProject.error?.code).toBe('23514');
    } finally {
      await teardownProjectFixture(other);
    }

    const current = await fx.svc
      .from('storyboards')
      .select('revision, source_script_library_id, source_version, source_fingerprint')
      .eq('id', storyboardId)
      .single();
    expect(current.data).toEqual({
      revision: saved.data.revision,
      source_script_library_id: scriptLibraryId,
      source_version: 'script-flow-v2',
      source_fingerprint: 'script-flow-v2',
    });
  });

  it('allows project members to read nested Storyboard media but only editors to upload it', async () => {
    const path = `${fx.editor.id}/${fx.projectId}/storyboards/${storyboardId}/shots/door/test.png`;
    const unreserved = await fx.editor.client.storage
      .from('project-assets')
      .upload(`${fx.editor.id}/${fx.projectId}/storyboards/${storyboardId}/shots/door/unreserved.png`, Buffer.from('unreserved'), {
        contentType: 'image/png',
        upsert: false,
      });
    expect(unreserved.error).not.toBeNull();

    const reservation = await reserveProjectStorage(fx.editor.client, {
      projectId: fx.projectId,
      bucketId: 'project-assets',
      objectPath: path,
      expectedBytes: Buffer.byteLength('storyboard-image'),
      displayName: 'test.png',
      mimeType: 'image/png',
      sourceKind: 'project_asset',
      sourceEntityId: storyboardId,
    });
    const uploaded = await fx.editor.client.storage
      .from('project-assets')
      .upload(path, Buffer.from('storyboard-image'), {
        contentType: 'image/png',
        upsert: false,
      });
    expect(uploaded.error).toBeNull();
    await finalizeProjectStorage(fx.editor.client, {
      reservationId: reservation.reservationId,
      actualBytes: Buffer.byteLength('storyboard-image'),
      sourceEntityId: storyboardId,
    });

    const viewed = await fx.viewer.client.storage.from('project-assets').download(path);
    expect(viewed.error).toBeNull();

    const viewerPath = `${fx.viewer.id}/${fx.projectId}/storyboards/${storyboardId}/shots/door/denied.png`;
    const denied = await fx.viewer.client.storage
      .from('project-assets')
      .upload(viewerPath, Buffer.from('denied'), {
        contentType: 'image/png',
        upsert: false,
      });
    expect(denied.error).not.toBeNull();

    await fx.svc.storage.from('project-assets').remove([path]);
  });
});
