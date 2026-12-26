jest.mock('server-only', () => ({}));

import {
  uploadStoryboardCharacterReference,
  StoryboardCharacterReferenceUploadError,
} from './storyboardCharacterReferenceUpload';
import { StoryboardConflictError } from '@/lib/storyboard-system/storyboardService';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const STORYBOARD_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const RESERVATION_ID = '44444444-4444-4444-8444-444444444444';

const content = {
  version: 1 as const,
  name: 'At the door',
  directorNotes: '',
  dialogue: [],
  source: null,
  characters: [{
    id: 'visitor',
    name: 'Visitor',
    appearance: 'Blue coat',
    reference: { path: 'old/visitor.png', mimeType: 'image/png' as const },
  }],
  shots: [],
};

const DEFAULT_PNG_BYTES = Uint8Array.from([137, 80, 78, 71]).buffer as ArrayBuffer;

function imageFile(options?: { type?: string; name?: string; bytes?: ArrayBuffer }) {
  return new File(
    [options?.bytes ?? DEFAULT_PNG_BYTES],
    options?.name ?? 'visitor.png',
    { type: options?.type ?? 'image/png' },
  );
}

function setup() {
  const upload = jest.fn().mockResolvedValue({ data: { path: 'uploaded' }, error: null });
  const remove = jest.fn().mockResolvedValue({ data: null, error: null });
  const supabase = {
    storage: { from: jest.fn(() => ({ upload, remove })) },
  } as never;
  const getStoryboard = jest.fn().mockResolvedValue({
    id: STORYBOARD_ID,
    project_id: PROJECT_ID,
    revision: 2,
    content: structuredClone(content),
  });
  const saveStoryboard = jest.fn().mockImplementation(async (_client, input) => ({
    id: STORYBOARD_ID,
    project_id: PROJECT_ID,
    revision: 3,
    content: input.content,
  }));
  return {
    supabase,
    upload,
    remove,
    getStoryboard,
    saveStoryboard,
    getUserProjectRole: jest.fn().mockResolvedValue({ role: 'editor', isOwner: false }),
    inspectProjectGameAssetBytes: jest.fn().mockResolvedValue({
      sha256: 'a'.repeat(64), width: 640, height: 960, hasTransparency: true,
    }),
    reserveProjectStorage: jest.fn().mockResolvedValue({ reservationId: RESERVATION_ID }),
    finalizeProjectStorage: jest.fn().mockResolvedValue({}),
    releaseProjectStorage: jest.fn().mockResolvedValue({}),
    removeStoryboardAsset: jest.fn().mockResolvedValue(undefined),
  };
}

async function uploadWith(dependencies: ReturnType<typeof setup>, file = imageFile()) {
  return uploadStoryboardCharacterReference({
    supabase: dependencies.supabase,
    actorUserId: USER_ID,
    storyboardId: STORYBOARD_ID,
    characterId: 'visitor',
    revision: 2,
    file,
  }, dependencies);
}

describe('uploadStoryboardCharacterReference', () => {
  it('requires editor permission before reserving or uploading storage', async () => {
    const dependencies = setup();
    dependencies.getUserProjectRole.mockResolvedValue({ role: 'viewer', isOwner: false });

    await expect(uploadWith(dependencies)).rejects.toMatchObject({
      name: 'StoryboardPermissionError',
    });

    expect(dependencies.reserveProjectStorage).not.toHaveBeenCalled();
    expect(dependencies.upload).not.toHaveBeenCalled();
    expect(dependencies.saveStoryboard).not.toHaveBeenCalled();
  });

  it('rejects unsupported, mismatched, oversized, and over-dimension images before storage', async () => {
    const unsupported = setup();
    await expect(uploadWith(unsupported, imageFile({ type: 'image/gif', name: 'visitor.gif' })))
      .rejects.toEqual(expect.objectContaining({ code: 'invalid_reference_file', status: 400 }));

    const oversized = setup();
    await expect(uploadWith(oversized, imageFile({
      bytes: new ArrayBuffer(10 * 1024 * 1024 + 1),
    }))).rejects.toEqual(expect.objectContaining({ code: 'reference_too_large', status: 413 }));

    const mismatched = setup();
    mismatched.inspectProjectGameAssetBytes.mockRejectedValue(new Error('Invalid project game asset'));
    await expect(uploadWith(mismatched)).rejects.toEqual(expect.objectContaining({
      code: 'invalid_reference_file', status: 400,
    }));

    const dimensions = setup();
    dimensions.inspectProjectGameAssetBytes.mockResolvedValue({
      sha256: 'a'.repeat(64), width: 8193, height: 100, hasTransparency: false,
    });
    await expect(uploadWith(dimensions)).rejects.toEqual(expect.objectContaining({
      code: 'invalid_reference_dimensions', status: 400,
    }));
    expect(dimensions.reserveProjectStorage).not.toHaveBeenCalled();
  });

  it('stores an inspected image and CAS-saves only current reference metadata', async () => {
    const dependencies = setup();

    const saved = await uploadWith(dependencies);

    expect(saved.revision).toBe(3);
    expect(dependencies.getUserProjectRole).toHaveBeenCalledWith(
      dependencies.supabase, PROJECT_ID, USER_ID,
    );
    expect(dependencies.reserveProjectStorage).toHaveBeenCalledWith(
      dependencies.supabase,
      expect.objectContaining({
        projectId: PROJECT_ID,
        bucketId: 'project-assets',
        expectedBytes: 4,
        mimeType: 'image/png',
        sourceKind: 'project_asset',
        sourceEntityId: STORYBOARD_ID,
      }),
    );
    expect(dependencies.upload).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`^${USER_ID}/${PROJECT_ID}/storyboards/${STORYBOARD_ID}/characters/visitor/.+\\.png$`)),
      Buffer.from([137, 80, 78, 71]),
      { contentType: 'image/png', upsert: false },
    );
    expect(dependencies.finalizeProjectStorage).toHaveBeenCalledWith(
      dependencies.supabase,
      { reservationId: RESERVATION_ID, actualBytes: 4, sourceEntityId: STORYBOARD_ID },
    );
    expect(dependencies.saveStoryboard).toHaveBeenCalledWith(
      dependencies.supabase,
      expect.objectContaining({ storyboardId: STORYBOARD_ID, revision: 2 }),
    );
    const savedReference = dependencies.saveStoryboard.mock.calls[0][1].content.characters[0].reference;
    expect(savedReference).toEqual({
      path: expect.any(String),
      mimeType: 'image/png',
      width: 640,
      height: 960,
    });
    expect(savedReference).not.toHaveProperty('bytes');
    expect(savedReference).not.toHaveProperty('storagePath');
    expect(savedReference).not.toHaveProperty('referenceAssetId');
    expect(dependencies.removeStoryboardAsset).toHaveBeenLastCalledWith(
      dependencies.supabase,
      expect.objectContaining({
        path: 'old/visitor.png',
        projectId: PROJECT_ID,
        storyboardId: STORYBOARD_ID,
        entity: { kind: 'character', id: 'visitor' },
      }),
    );
  });

  it('removes the new object and preserves the previous reference when CAS save conflicts', async () => {
    const dependencies = setup();
    dependencies.saveStoryboard.mockRejectedValue(new StoryboardConflictError());

    await expect(uploadWith(dependencies)).rejects.toBeInstanceOf(StoryboardConflictError);

    const uploadedPath = dependencies.upload.mock.calls[0][0];
    expect(dependencies.removeStoryboardAsset).toHaveBeenCalledWith(
      dependencies.supabase,
      expect.objectContaining({ path: uploadedPath }),
    );
    expect(dependencies.removeStoryboardAsset).not.toHaveBeenCalledWith(
      dependencies.supabase,
      expect.objectContaining({ path: 'old/visitor.png' }),
    );
    expect(content.characters[0].reference).toEqual({
      path: 'old/visitor.png', mimeType: 'image/png',
    });
  });

  it('releases the reservation and removes an uploaded object when finalization fails', async () => {
    const dependencies = setup();
    dependencies.finalizeProjectStorage.mockRejectedValue(new Error('finalize failed'));

    await expect(uploadWith(dependencies)).rejects.toBeInstanceOf(
      StoryboardCharacterReferenceUploadError,
    );

    const uploadedPath = dependencies.upload.mock.calls[0][0];
    expect(dependencies.removeStoryboardAsset).toHaveBeenCalledWith(
      dependencies.supabase,
      expect.objectContaining({ path: uploadedPath }),
    );
    expect(dependencies.releaseProjectStorage).toHaveBeenCalledWith(
      dependencies.supabase, RESERVATION_ID,
    );
    expect(dependencies.saveStoryboard).not.toHaveBeenCalled();
  });

  it('keeps the CAS conflict primary when rollback cleanup fails and logs the quota risk', async () => {
    const dependencies = setup();
    const conflict = new StoryboardConflictError();
    dependencies.saveStoryboard.mockRejectedValue(conflict);
    dependencies.removeStoryboardAsset.mockRejectedValue(new Error('settlement unavailable'));
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(uploadWith(dependencies)).rejects.toBe(conflict);

    expect(consoleError).toHaveBeenCalledWith(
      '[storyboard-character-reference] rollback cleanup failed',
      expect.any(Error),
    );
  });

  it('surfaces old-reference deletion or settlement failure after the replacement CAS succeeds', async () => {
    const dependencies = setup();
    dependencies.removeStoryboardAsset.mockRejectedValue(new Error('settlement unavailable'));
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(uploadWith(dependencies)).rejects.toMatchObject({
      name: 'StoryboardCharacterReferenceCleanupError',
      storyboard: { revision: 3 },
    });

    expect(dependencies.saveStoryboard).toHaveBeenCalledTimes(1);
    expect(dependencies.removeStoryboardAsset).toHaveBeenCalledWith(
      dependencies.supabase,
      expect.objectContaining({
        path: 'old/visitor.png',
        projectId: PROJECT_ID,
        storyboardId: STORYBOARD_ID,
        entity: { kind: 'character', id: 'visitor' },
      }),
    );
    const uploadedPath = dependencies.upload.mock.calls[0][0];
    expect(dependencies.removeStoryboardAsset).not.toHaveBeenCalledWith(
      dependencies.supabase,
      expect.objectContaining({ path: uploadedPath }),
    );
    expect(consoleError).toHaveBeenCalledWith(
      '[storyboard-character-reference] committed cleanup failed',
      expect.any(Error),
    );
  });
});
