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
});
