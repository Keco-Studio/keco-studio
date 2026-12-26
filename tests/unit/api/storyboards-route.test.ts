import { NextRequest } from 'next/server';

const listStoryboards = jest.fn();
const createStoryboard = jest.fn();
const createScriptStoryboard = jest.fn();
const getStoryboard = jest.fn();
const saveStoryboard = jest.fn();
const updateStoryboardMetadata = jest.fn();
const deleteStoryboard = jest.fn();
const getUserProjectRole = jest.fn();
const readScriptFlow = jest.fn();
const buildStoryboardSourceSnapshot = jest.fn();

class StoryboardConflictError extends Error {}
class StoryboardNotFoundError extends Error {}
class StoryboardPermissionError extends Error {}

let authenticatedUser: { id: string } | null = null;
const mockSupabase = { client: 'supabase' };

const withAuth = jest.fn(
  (
    handler: unknown,
    options: { unauthorizedResponse?: () => Response } = {},
  ) =>
    async (request: NextRequest, context?: unknown) => {
      if (!authenticatedUser) {
        return (
          options.unauthorizedResponse?.() ??
          Response.json({ error: 'Please sign in to continue' }, { status: 401 })
        );
      }
      return (handler as Function)(request, context, {
        supabase: mockSupabase,
        user: authenticatedUser,
      });
    },
);

jest.mock('@/lib/auth/route-auth', () => ({
  withAuth: (...args: unknown[]) => withAuth(...args),
}));
jest.mock('@/lib/services/authorizationService', () => ({
  AuthorizationError: class AuthorizationError extends Error {},
  getUserProjectRole: (...args: unknown[]) => getUserProjectRole(...args),
}));
jest.mock('@/lib/storyboard-system/storyboardService', () => ({
  StoryboardConflictError,
  StoryboardNotFoundError,
  StoryboardPermissionError,
  listStoryboards: (...args: unknown[]) => listStoryboards(...args),
  createStoryboard: (...args: unknown[]) => createStoryboard(...args),
  createScriptStoryboard: (...args: unknown[]) => createScriptStoryboard(...args),
  getStoryboard: (...args: unknown[]) => getStoryboard(...args),
  saveStoryboard: (...args: unknown[]) => saveStoryboard(...args),
  updateStoryboardMetadata: (...args: unknown[]) =>
    updateStoryboardMetadata(...args),
  deleteStoryboard: (...args: unknown[]) => deleteStoryboard(...args),
}));
jest.mock('@/lib/server/scriptFlowEditingService', () => ({
  readScriptFlow: (...args: unknown[]) => readScriptFlow(...args),
}));
jest.mock('@/lib/storyboard-system/sourceSnapshot', () => ({
  buildStoryboardSourceSnapshot: (...args: unknown[]) => buildStoryboardSourceSnapshot(...args),
}));

import { GET as LIST, POST } from '@/app/api/storyboards/route';
import {
  DELETE,
  GET,
  PATCH,
} from '@/app/api/storyboards/[storyboardId]/route';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const STORYBOARD_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const MEDIA_ROOT = `${USER_ID}/${PROJECT_ID}/storyboards/${STORYBOARD_ID}`;
const mediaContent = {
  version: 1 as const,
  name: 'Opening',
  directorNotes: '',
  dialogue: [],
  source: null,
  characters: [
    {
      id: 'visitor', name: 'Visitor', appearance: 'Blue raincoat',
      reference: {
        path: `${MEDIA_ROOT}/characters/visitor/44444444-4444-4444-8444-444444444444.png`,
        mimeType: 'image/png' as const,
      },
    },
    {
      id: 'host', name: 'Host', appearance: 'Black coat',
      reference: {
        path: `${MEDIA_ROOT}/characters/host/55555555-5555-4555-8555-555555555555.png`,
        mimeType: 'image/png' as const,
      },
    },
  ],
  shots: [
    {
      id: 'door', sourceRowId: null, scene: 'Door', speaker: '', dialogue: '',
      durationSeconds: 3, cameraMovement: 'static' as const, effects: [], branches: [],
      artwork: {
        path: `${MEDIA_ROOT}/shots/door/66666666-6666-4666-8666-666666666666.png`,
        mimeType: 'image/png' as const,
      },
      backdrop: {
        path: `${MEDIA_ROOT}/shots/door/backdrops/77777777-7777-4777-8777-777777777777.webp`,
        mimeType: 'image/webp' as const,
      },
    },
    {
      id: 'hall', sourceRowId: null, scene: 'Hall', speaker: '', dialogue: '',
      durationSeconds: 3, cameraMovement: 'static' as const, effects: [], branches: [],
    },
  ],
};
const params = { params: Promise.resolve({ storyboardId: STORYBOARD_ID }) };
const row = {
  id: STORYBOARD_ID,
  project_id: PROJECT_ID,
  folder_id: null,
  name: 'Opening',
  source_script_library_id: null,
  source_version: null,
  source_fingerprint: null,
  content: {
    version: 1,
    name: 'Opening',
    directorNotes: '',
    dialogue: [],
    characters: [],
    shots: [],
    source: null,
  },
  revision: 1,
  created_by: USER_ID,
  created_at: '2026-11-30T00:00:00.000Z',
  updated_at: '2026-11-30T00:00:00.000Z',
};

describe('Storyboard file API', () => {
  beforeEach(() => {
    authenticatedUser = { id: USER_ID };
    for (const mock of [
      listStoryboards,
      createStoryboard,
      createScriptStoryboard,
      getStoryboard,
      saveStoryboard,
      updateStoryboardMetadata,
      deleteStoryboard,
      getUserProjectRole,
    ]) {
      mock.mockReset();
    }
    getUserProjectRole.mockResolvedValue({ role: 'editor' });
    readScriptFlow.mockReset().mockResolvedValue({
      rows: [{ id: 'row-1', values: { Name: 'Visitor', Content: 'Hello' } }],
      fingerprint: 'script-v1',
      characterProfiles: [{ name: 'Visitor', description: 'Blue raincoat' }],
    });
    buildStoryboardSourceSnapshot.mockReset().mockReturnValue({ ...row.content, name: 'Current Script shots' });
    listStoryboards.mockResolvedValue([row]);
    createStoryboard.mockResolvedValue(row);
    createScriptStoryboard.mockResolvedValue({ storyboard: row, reused: false });
    getStoryboard.mockResolvedValue(row);
    saveStoryboard.mockResolvedValue({ ...row, revision: 2 });
    updateStoryboardMetadata.mockResolvedValue({ ...row, revision: 2 });
    deleteStoryboard.mockResolvedValue(undefined);
  });

  it('requires authentication and project access before listing files', async () => {
    authenticatedUser = null;
    const unauthorized = await LIST(
      new NextRequest(`https://example.test/api/storyboards?projectId=${PROJECT_ID}`),
      undefined as never,
    );
    expect(unauthorized.status).toBe(401);

    authenticatedUser = { id: USER_ID };
    const response = await LIST(
      new NextRequest(`https://example.test/api/storyboards?projectId=${PROJECT_ID}`),
      undefined as never,
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ storyboards: [row] });
    expect(getUserProjectRole).toHaveBeenCalledWith(
      mockSupabase,
      PROJECT_ID,
      USER_ID,
    );
  });

  it('creates an empty Storyboard in the selected folder', async () => {
    const response = await POST(
      new NextRequest('https://example.test/api/storyboards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectId: PROJECT_ID,
          folderId: null,
          name: 'Opening',
        }),
      }),
      undefined as never,
    );

    expect(response.status).toBe(201);
    expect(createStoryboard).toHaveBeenCalledWith(mockSupabase, {
      projectId: PROJECT_ID,
      folderId: null,
      name: 'Opening',
      createdBy: USER_ID,
    });
  });

  it('creates a Storyboard from the selected saved Script in one request', async () => {
    const scriptLibraryId = '44444444-4444-4444-8444-444444444444';
    const response = await POST(
      new NextRequest('https://example.test/api/storyboards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectId: PROJECT_ID,
          folderId: null,
          name: 'Imported opening',
          scriptLibraryId,
        }),
      }),
      undefined as never,
    );

    expect(response.status).toBe(201);
    expect(readScriptFlow).toHaveBeenCalledWith({
      supabase: mockSupabase,
      actorUserId: USER_ID,
      projectId: PROJECT_ID,
      libraryId: scriptLibraryId,
    });
    expect(createScriptStoryboard).toHaveBeenCalledWith(mockSupabase, expect.objectContaining({
      projectId: PROJECT_ID,
      folderId: null,
      name: 'Imported opening',
      content: expect.objectContaining({ name: 'Imported opening' }),
      scriptLibraryId,
    }));
    expect(createStoryboard).not.toHaveBeenCalled();
  });

  it('returns the latest Storyboard already linked to the Script without creating', async () => {
    const scriptLibraryId = '44444444-4444-4444-8444-444444444444';
    const older = {
      ...row,
      id: '55555555-5555-4555-8555-555555555555',
      source_script_library_id: scriptLibraryId,
      updated_at: '2026-12-20T00:00:00.000Z',
    };
    const newer = {
      ...row,
      id: '66666666-6666-4666-8666-666666666666',
      source_script_library_id: scriptLibraryId,
      updated_at: '2026-12-25T00:00:00.000Z',
    };
    const unrelated = {
      ...row,
      id: '77777777-7777-4777-8777-777777777777',
      source_script_library_id: '88888888-8888-4888-8888-888888888888',
      updated_at: '2026-12-26T00:00:00.000Z',
    };
    listStoryboards.mockResolvedValue([older, unrelated, newer]);

    const response = await POST(
      new NextRequest('https://example.test/api/storyboards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectId: PROJECT_ID,
          folderId: null,
          name: 'Imported opening',
          scriptLibraryId,
        }),
      }),
      undefined as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ storyboard: newer, reused: true });
    expect(readScriptFlow).not.toHaveBeenCalled();
    expect(buildStoryboardSourceSnapshot).not.toHaveBeenCalled();
    expect(createStoryboard).not.toHaveBeenCalled();
    expect(createScriptStoryboard).not.toHaveBeenCalled();
  });

  it('maps concurrent atomic create results to HTTP 201 and HTTP 200', async () => {
    const scriptLibraryId = '44444444-4444-4444-8444-444444444444';
    const linked = { ...row, source_script_library_id: scriptLibraryId };
    listStoryboards.mockResolvedValue([]);
    createScriptStoryboard
      .mockResolvedValueOnce({ storyboard: linked, reused: false })
      .mockResolvedValueOnce({ storyboard: linked, reused: true });
    const request = () => POST(
      new NextRequest('https://example.test/api/storyboards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectId: PROJECT_ID,
          folderId: null,
          name: 'Imported opening',
          scriptLibraryId,
        }),
      }),
      undefined as never,
    );

    const responses = await Promise.all([request(), request()]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    await expect(responses[0].json()).resolves.toEqual(expect.objectContaining({
      storyboard: linked,
    }));
    await expect(responses[1].json()).resolves.toEqual(expect.objectContaining({
      storyboard: linked,
    }));
    expect(createScriptStoryboard).toHaveBeenCalledTimes(2);
    expect(createStoryboard).not.toHaveBeenCalled();
  });

  it('reads and saves one file with its expected revision', async () => {
    const read = await GET(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}`),
      params,
    );
    expect(read.status).toBe(200);
    await expect(read.json()).resolves.toEqual({ storyboard: row });

    const save = await PATCH(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ revision: 1, content: row.content }),
      }),
      params,
    );
    expect(save.status).toBe(200);
    expect(saveStoryboard).toHaveBeenCalledWith(mockSupabase, {
      storyboardId: STORYBOARD_ID,
      revision: 1,
      content: row.content,
    });
  });

  it('maps a stale revision to HTTP 409', async () => {
    saveStoryboard.mockRejectedValue(new StoryboardConflictError());
    const response = await PATCH(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ revision: 1, content: row.content }),
      }),
      params,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: 'Storyboard was changed elsewhere. Reload before saving again.',
    });
  });

  it('returns 409 before media validation when a stale client retains its formerly valid reference', async () => {
    const oldReference = mediaContent.characters[0].reference;
    const current = {
      ...row,
      revision: 2,
      content: {
        ...mediaContent,
        characters: [{
          ...mediaContent.characters[0],
          reference: {
            path: `${MEDIA_ROOT}/characters/visitor/88888888-8888-4888-8888-888888888888.png`,
            mimeType: 'image/png' as const,
          },
        }, mediaContent.characters[1]],
      },
    };
    getStoryboard.mockResolvedValue(current);

    const response = await PATCH(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          revision: 1,
          content: {
            ...mediaContent,
            characters: [{ ...mediaContent.characters[0], reference: oldReference }, mediaContent.characters[1]],
          },
        }),
      }),
      params,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: 'Storyboard was changed elsewhere. Reload before saving again.',
    });
    expect(saveStoryboard).not.toHaveBeenCalled();
  });

  it.each([
    ['character reference', (content: typeof mediaContent) => ({
      ...content,
      characters: [{
        ...content.characters[0],
        reference: { ...content.characters[0].reference, path: `${MEDIA_ROOT}/characters/visitor/99999999-9999-4999-8999-999999999999.png` },
      }, content.characters[1]],
    })],
    ['shot artwork', (content: typeof mediaContent) => ({
      ...content,
      shots: [{
        ...content.shots[0],
        artwork: { ...content.shots[0].artwork, path: `${MEDIA_ROOT}/shots/door/99999999-9999-4999-8999-999999999999.png` },
      }, content.shots[1]],
    })],
    ['shot backdrop', (content: typeof mediaContent) => ({
      ...content,
      shots: [{
        ...content.shots[0],
        backdrop: { ...content.shots[0].backdrop, path: `${MEDIA_ROOT}/shots/door/backdrops/99999999-9999-4999-8999-999999999999.webp` },
      }, content.shots[1]],
    })],
    ['cross-entity move', (content: typeof mediaContent) => ({
      ...content,
      characters: [
        { ...content.characters[0], reference: content.characters[1].reference },
        { ...content.characters[1], reference: undefined },
      ],
    })],
  ])('returns 422 for a current-revision client-authored %s', async (_label, mutate) => {
    const current = { ...row, revision: 2, content: mediaContent };
    getStoryboard.mockResolvedValue(current);

    const response = await PATCH(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ revision: 2, content: mutate(mediaContent) }),
      }),
      params,
    );

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toEqual({ error: 'Invalid Storyboard media reference' });
    expect(saveStoryboard).not.toHaveBeenCalled();
  });

  it.each([
    ['retains exact references', mediaContent],
    ['removes references', {
      ...mediaContent,
      characters: mediaContent.characters.map((character) => ({
        id: character.id, name: character.name, appearance: character.appearance,
      })),
      shots: mediaContent.shots.map((shot) => ({
        id: shot.id, sourceRowId: shot.sourceRowId, scene: shot.scene, speaker: shot.speaker,
        dialogue: shot.dialogue, durationSeconds: shot.durationSeconds,
        cameraMovement: shot.cameraMovement, effects: shot.effects, branches: shot.branches,
      })),
    }],
  ])('allows a current-revision PATCH that %s', async (_label, content) => {
    getStoryboard.mockResolvedValue({ ...row, revision: 2, content: mediaContent });

    const response = await PATCH(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ revision: 2, content }),
      }),
      params,
    );

    expect(response.status).toBe(200);
    expect(saveStoryboard).toHaveBeenCalledWith(mockSupabase, {
      storyboardId: STORYBOARD_ID,
      revision: 2,
      content,
    });
  });

  it('rejects a client-authored media reference instead of persisting a forged storage path', async () => {
    const forgedContent = {
      ...row.content,
      characters: [{
        id: 'visitor',
        name: 'Visitor',
        appearance: 'Blue raincoat',
        reference: {
          path: `${USER_ID}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/storyboards/${STORYBOARD_ID}/characters/visitor/55555555-5555-4555-8555-555555555555.png`,
          mimeType: 'image/png',
        },
      }],
    };

    const response = await PATCH(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ revision: 1, content: forgedContent }),
      }),
      params,
    );

    expect(response.status).toBe(422);
    expect(getStoryboard).toHaveBeenCalledWith(mockSupabase, STORYBOARD_ID);
    expect(saveStoryboard).not.toHaveBeenCalled();
  });

  it('allows PATCH to retain an exact server-authored media reference', async () => {
    const reference = {
      path: `${USER_ID}/${PROJECT_ID}/storyboards/${STORYBOARD_ID}/characters/visitor/55555555-5555-4555-8555-555555555555.png`,
      mimeType: 'image/png' as const,
    };
    const persisted = {
      ...row,
      content: {
        ...row.content,
        characters: [{
          id: 'visitor', name: 'Visitor', appearance: 'Blue raincoat', reference,
        }],
      },
    };
    getStoryboard.mockResolvedValue(persisted);

    const response = await PATCH(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          revision: 1,
          content: {
            ...persisted.content,
            directorNotes: 'Keep the portrait.',
            characters: [{
              ...persisted.content.characters[0],
              reference: { ...reference, bytes: 'client-base64-must-not-persist' },
            }],
          },
        }),
      }),
      params,
    );

    expect(response.status).toBe(200);
    expect(saveStoryboard).toHaveBeenCalledWith(mockSupabase, expect.objectContaining({
      storyboardId: STORYBOARD_ID,
      content: expect.objectContaining({ characters: persisted.content.characters }),
    }));
    expect(saveStoryboard.mock.calls[0][1].content.characters[0].reference)
      .not.toHaveProperty('bytes');
  });

  it('renames, moves, and deletes through the file service', async () => {
    const rename = await PATCH(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ revision: 1, name: 'Renamed', folderId: null }),
      }),
      params,
    );
    expect(rename.status).toBe(200);
    expect(updateStoryboardMetadata).toHaveBeenCalledWith(mockSupabase, {
      storyboardId: STORYBOARD_ID,
      revision: 1,
      name: 'Renamed',
      folderId: null,
    });

    const removed = await DELETE(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}`, {
        method: 'DELETE',
      }),
      params,
    );
    expect(removed.status).toBe(204);
    expect(deleteStoryboard).toHaveBeenCalledWith(mockSupabase, STORYBOARD_ID);
  });

  it('returns 404 for a file hidden by RLS or already deleted', async () => {
    getStoryboard.mockRejectedValue(new StoryboardNotFoundError());
    const response = await GET(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}`),
      params,
    );
    expect(response.status).toBe(404);
  });
});
