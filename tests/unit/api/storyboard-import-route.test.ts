import { NextRequest } from 'next/server';

const previewStoryboardImport = jest.fn();
const applyStoryboardImport = jest.fn();
class StoryboardImportChangedError extends Error {}
let authenticatedUser: { id: string } | null = null;

const withAuth = jest.fn(
  (handler: unknown) => async (request: NextRequest, context: unknown) => {
    if (!authenticatedUser) {
      return Response.json({ error: 'unauthorized' }, { status: 401 });
    }
    return (handler as Function)(request, context, {
      supabase: { client: 'supabase' },
      user: authenticatedUser,
    });
  },
);

jest.mock('@/lib/auth/route-auth', () => ({
  withAuth: (...args: unknown[]) => withAuth(...args),
}));
jest.mock('@/lib/server/storyboardImportService', () => ({
  StoryboardImportChangedError,
  previewStoryboardImport: (...args: unknown[]) => previewStoryboardImport(...args),
  applyStoryboardImport: (...args: unknown[]) => applyStoryboardImport(...args),
}));

import { POST } from '@/app/api/storyboards/[storyboardId]/import/route';

const STORYBOARD_ID = '22222222-2222-4222-8222-222222222222';
const SCRIPT_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '44444444-4444-4444-8444-444444444444';
const params = { params: Promise.resolve({ storyboardId: STORYBOARD_ID }) };

function request(body: unknown) {
  return POST(
    new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    params,
  );
}

describe('Storyboard Script import API', () => {
  beforeEach(() => {
    authenticatedUser = { id: USER_ID };
    previewStoryboardImport.mockReset();
    applyStoryboardImport.mockReset();
    previewStoryboardImport.mockResolvedValue({
      diff: { added: 2, removed: 1, invalidated: 1 },
      fingerprint: 'preview-fingerprint',
      sourceChanged: true,
    });
    applyStoryboardImport.mockResolvedValue({ id: STORYBOARD_ID, revision: 2 });
  });

  it('returns a dry-run diff without saving', async () => {
    const response = await request({ mode: 'preview', scriptLibraryId: SCRIPT_ID });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      preview: {
        diff: { added: 2, removed: 1, invalidated: 1 },
        fingerprint: 'preview-fingerprint',
        sourceChanged: true,
      },
    });
    expect(previewStoryboardImport).toHaveBeenCalledWith({
      supabase: { client: 'supabase' },
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      scriptLibraryId: SCRIPT_ID,
    });
    expect(applyStoryboardImport).not.toHaveBeenCalled();
  });

  it('applies only a confirmed preview for the expected revision', async () => {
    const response = await request({
      mode: 'apply',
      scriptLibraryId: SCRIPT_ID,
      expectedRevision: 1,
      expectedFingerprint: 'preview-fingerprint',
    });

    expect(response.status).toBe(200);
    expect(applyStoryboardImport).toHaveBeenCalledWith({
      supabase: { client: 'supabase' },
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      scriptLibraryId: SCRIPT_ID,
      expectedRevision: 1,
      expectedFingerprint: 'preview-fingerprint',
    });
  });

  it('returns 409 if the Script or Storyboard changed after preview', async () => {
    applyStoryboardImport.mockRejectedValue(new StoryboardImportChangedError());
    const response = await request({
      mode: 'apply',
      scriptLibraryId: SCRIPT_ID,
      expectedRevision: 1,
      expectedFingerprint: 'old-preview',
    });
    expect(response.status).toBe(409);
  });

  it('rejects invalid input without calling either import operation', async () => {
    const response = await request({ mode: 'apply', scriptLibraryId: 'not-a-uuid' });
    expect(response.status).toBe(400);
    expect(previewStoryboardImport).not.toHaveBeenCalled();
    expect(applyStoryboardImport).not.toHaveBeenCalled();
  });
});
