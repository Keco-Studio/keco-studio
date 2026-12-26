import { NextRequest } from 'next/server';

const uploadStoryboardCharacterReference = jest.fn();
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
  constructor(readonly storyboard: unknown) { super('reference_cleanup_failed'); }
}
class MockConflictError extends Error {}
class MockNotFoundError extends Error {}
class MockPermissionError extends Error {}

jest.mock('@/lib/auth/route-auth', () => ({
  withAuth: (...args: unknown[]) => withAuth(...args),
}));
jest.mock('@/lib/server/storyboardCharacterReferenceUpload', () => ({
  StoryboardCharacterReferenceUploadError: MockUploadError,
  StoryboardCharacterReferenceCleanupError: MockCleanupError,
  uploadStoryboardCharacterReference: (...args: unknown[]) =>
    uploadStoryboardCharacterReference(...args),
}));
jest.mock('@/lib/storyboard-system/storyboardService', () => ({
  StoryboardConflictError: MockConflictError,
  StoryboardNotFoundError: MockNotFoundError,
  StoryboardPermissionError: MockPermissionError,
}));

import { POST } from '@/app/api/storyboards/[storyboardId]/characters/[characterId]/reference/route';

const STORYBOARD_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const validFile = new File([new Uint8Array([137, 80, 78, 71])], 'visitor.png', {
  type: 'image/png',
});

function request(options?: { storyboardId?: string; characterId?: string; revision?: string; file?: File }) {
  const body = new FormData();
  body.set('revision', options?.revision ?? '2');
  body.set('file', options?.file ?? validFile);
  const storyboardId = options?.storyboardId ?? STORYBOARD_ID;
  const characterId = options?.characterId ?? 'visitor';
  return POST(new NextRequest(
    `https://example.test/api/storyboards/${storyboardId}/characters/${characterId}/reference`,
    { method: 'POST', body },
  ), { params: Promise.resolve({ storyboardId, characterId }) });
}

describe('Storyboard character reference upload route', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    authenticatedUser = { id: USER_ID };
    uploadStoryboardCharacterReference.mockResolvedValue({
      id: STORYBOARD_ID,
      revision: 3,
      content: { characters: [] },
    });
  });

  it('requires authentication and validates all path/form identities', async () => {
    authenticatedUser = null;
    expect((await request()).status).toBe(401);

    authenticatedUser = { id: USER_ID };
    expect((await request({ storyboardId: 'not-a-uuid' })).status).toBe(400);
    expect((await request({ characterId: '' })).status).toBe(400);
    expect((await request({ revision: '2.5' })).status).toBe(400);
    expect((await request({ file: new File(['hello'], 'hello.txt', { type: 'text/plain' }) })).status)
      .toBe(400);
    expect(uploadStoryboardCharacterReference).not.toHaveBeenCalled();
  });

  it('uploads multipart bytes against the authenticated actor and current revision', async () => {
    const response = await request();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      storyboard: expect.objectContaining({ id: STORYBOARD_ID, revision: 3 }),
    });
    expect(uploadStoryboardCharacterReference).toHaveBeenCalledWith({
      supabase: { client: 'supabase' },
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      characterId: 'visitor',
      revision: 2,
      file: expect.any(File),
    });
  });

  it.each([
    [new MockPermissionError(), 403],
    [new MockNotFoundError(), 404],
    [new MockConflictError(), 409],
    [new MockUploadError('reference_too_large', 413), 413],
    [new MockUploadError('invalid_reference_file', 400), 400],
  ])('maps expected failures without leaking storage details', async (error, status) => {
    uploadStoryboardCharacterReference.mockRejectedValue(error);
    const response = await request();
    expect(response.status).toBe(status);
    expect(JSON.stringify(await response.json())).not.toContain('project-assets');
  });

  it('returns the committed replacement with a visible warning when old-file settlement fails', async () => {
    uploadStoryboardCharacterReference.mockRejectedValue(new MockCleanupError({
      id: STORYBOARD_ID,
      revision: 3,
      content: { characters: [] },
    }));

    const response = await request();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      storyboard: expect.objectContaining({ id: STORYBOARD_ID, revision: 3 }),
      warning: 'Portrait was saved, but the previous portrait cleanup must be retried.',
      code: 'reference_cleanup_failed',
    });
  });
});
