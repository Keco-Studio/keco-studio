import { NextRequest } from 'next/server';

const uploadStoryboardShotBackdrop = jest.fn();
let authenticatedUser: { id: string } | null = null;

const withAuth = jest.fn(
  (handler: unknown, options: { unauthorizedResponse?: () => Response } = {}) =>
    async (request: NextRequest, context: unknown) => {
      if (!authenticatedUser) {
        return options.unauthorizedResponse?.() ?? Response.json({}, { status: 401 });
      }
      return (handler as Function)(request, context, {
        supabase: { client: 'supabase' },
        user: authenticatedUser,
      });
    },
);

class MockUploadError extends Error {
  constructor(readonly code: string, readonly status: number) { super(code); }
}
class MockCleanupError extends Error {
  constructor(readonly storyboard: unknown) { super('backdrop_cleanup_failed'); }
}
class MockConflictError extends Error {}
class MockNotFoundError extends Error {}
class MockPermissionError extends Error {}

jest.mock('@/lib/auth/route-auth', () => ({
  withAuth: (...args: unknown[]) => withAuth(...args),
}));
jest.mock('@/lib/server/storyboardShotBackdropUpload', () => ({
  StoryboardShotBackdropUploadError: MockUploadError,
  StoryboardShotBackdropCleanupError: MockCleanupError,
  uploadStoryboardShotBackdrop: (...args: unknown[]) => uploadStoryboardShotBackdrop(...args),
}));
jest.mock('@/lib/storyboard-system/storyboardService', () => ({
  StoryboardConflictError: MockConflictError,
  StoryboardNotFoundError: MockNotFoundError,
  StoryboardPermissionError: MockPermissionError,
}));

import { POST } from '@/app/api/storyboards/[storyboardId]/shots/[shotId]/backdrop/route';

const STORYBOARD_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const validFile = new File([new Uint8Array([137, 80, 78, 71])], 'door.png', {
  type: 'image/png',
});

function request(options?: { storyboardId?: string; shotId?: string; revision?: string; file?: File }) {
  const body = new FormData();
  body.set('revision', options?.revision ?? '2');
  body.set('file', options?.file ?? validFile);
  const storyboardId = options?.storyboardId ?? STORYBOARD_ID;
  const shotId = options?.shotId ?? 'door';
  return POST(new NextRequest(
    `https://example.test/api/storyboards/${storyboardId}/shots/${shotId}/backdrop`,
    { method: 'POST', body },
  ), { params: Promise.resolve({ storyboardId, shotId }) });
}

describe('Storyboard shot backdrop upload route', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    authenticatedUser = { id: USER_ID };
    uploadStoryboardShotBackdrop.mockResolvedValue({
      id: STORYBOARD_ID,
      revision: 3,
      content: { shots: [] },
    });
  });

  it('requires authentication and validates multipart identity fields', async () => {
    authenticatedUser = null;
    expect((await request()).status).toBe(401);

    authenticatedUser = { id: USER_ID };
    expect((await request({ storyboardId: 'not-a-uuid' })).status).toBe(400);
    expect((await request({ shotId: '' })).status).toBe(400);
    expect((await request({ revision: '2.5' })).status).toBe(400);
    expect((await request({ file: new File(['hello'], 'hello.txt', { type: 'text/plain' }) })).status)
      .toBe(400);
    expect(uploadStoryboardShotBackdrop).not.toHaveBeenCalled();
  });

  it('uploads multipart bytes against the authenticated actor and current revision', async () => {
    const response = await request();

    expect(response.status).toBe(200);
    expect(uploadStoryboardShotBackdrop).toHaveBeenCalledWith({
      supabase: { client: 'supabase' },
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      shotId: 'door',
      revision: 2,
      file: expect.any(File),
    });
  });

  it.each([
    [new MockPermissionError(), 403],
    [new MockNotFoundError(), 404],
    [new MockConflictError(), 409],
    [new MockUploadError('backdrop_too_large', 413), 413],
    [new MockUploadError('invalid_backdrop_file', 400), 400],
  ])('maps expected failures without exposing storage paths', async (error, status) => {
    uploadStoryboardShotBackdrop.mockRejectedValue(error);
    const response = await request();
    expect(response.status).toBe(status);
    expect(JSON.stringify(await response.json())).not.toContain('project-assets');
  });

  it('returns the committed replacement with a cleanup warning', async () => {
    uploadStoryboardShotBackdrop.mockRejectedValue(new MockCleanupError({
      id: STORYBOARD_ID, revision: 3, content: { shots: [] },
    }));

    const response = await request();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      storyboard: { id: STORYBOARD_ID, revision: 3 },
      code: 'backdrop_cleanup_failed',
    });
  });
});
