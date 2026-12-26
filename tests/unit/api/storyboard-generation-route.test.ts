import { NextRequest } from 'next/server';

const generateStoryboardAction = jest.fn();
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
jest.mock('@/lib/server/storyboardGeneration', () => ({
  StoryboardGenerationError: class StoryboardGenerationError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  },
  StoryboardGenerationCleanupError: class StoryboardGenerationCleanupError extends Error {
    constructor(readonly storyboard: unknown) { super('generation_cleanup_failed'); }
  },
  generateStoryboardAction: (...args: unknown[]) => generateStoryboardAction(...args),
}));

import { POST } from '@/app/api/storyboards/[storyboardId]/generate/route';

const STORYBOARD_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';

function request(body: unknown) {
  return POST(
    new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ storyboardId: STORYBOARD_ID }) },
  );
}

describe('Storyboard generation API', () => {
  beforeEach(() => {
    authenticatedUser = { id: USER_ID };
    generateStoryboardAction.mockReset().mockResolvedValue({
      id: STORYBOARD_ID,
      revision: 3,
    });
  });

  it('accepts file identity and revision without trusting a client board', async () => {
    const response = await request({
      action: 'shot-artwork',
      revision: 2,
      shotId: 'door',
      brief: 'Rainy evening',
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      storyboard: { id: STORYBOARD_ID, revision: 3 },
    });
    expect(generateStoryboardAction).toHaveBeenCalledWith({
      supabase: { client: 'supabase' },
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      signal: expect.any(AbortSignal),
    }, {
      action: 'shot-artwork',
      revision: 2,
      shotId: 'door',
      brief: 'Rainy evening',
    });
  });

  it('rejects a client-supplied aggregate and malformed actions', async () => {
    const response = await request({
      action: 'shot-artwork',
      revision: 2,
      shotId: 'door',
      brief: '',
      board: { version: 1 },
    });
    expect(response.status).toBe(400);
    expect(generateStoryboardAction).not.toHaveBeenCalled();
  });

  it('requires authentication', async () => {
    authenticatedUser = null;
    expect((await request({ action: 'directions', revision: 2, brief: 'Push in' })).status)
      .toBe(401);
  });

  it('does not expose provider or storage exception messages', async () => {
    const { StoryboardGenerationError } = jest.requireMock('@/lib/server/storyboardGeneration') as {
      StoryboardGenerationError: new (message: string, status: number) => Error;
    };
    generateStoryboardAction.mockRejectedValue(
      new StoryboardGenerationError('bucket project-assets internal detail', 502),
    );
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await request({
      action: 'shot-artwork', revision: 2, shotId: 'door', brief: '',
    });

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: 'Storyboard generation failed. The previous file was preserved.',
    });
    expect(consoleError).toHaveBeenCalled();
  });

  it('returns the committed generation result with a deterministic cleanup warning', async () => {
    const { StoryboardGenerationCleanupError } = jest.requireMock('@/lib/server/storyboardGeneration') as {
      StoryboardGenerationCleanupError: new (storyboard: unknown) => Error;
    };
    const storyboard = { id: STORYBOARD_ID, revision: 3 };
    generateStoryboardAction.mockRejectedValue(new StoryboardGenerationCleanupError(storyboard));

    const response = await request({
      action: 'shot-artwork', revision: 2, shotId: 'door', brief: '',
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      storyboard,
      warning: 'Artwork was saved, but previous media cleanup must be retried.',
      code: 'generation_cleanup_failed',
    });
  });
});
