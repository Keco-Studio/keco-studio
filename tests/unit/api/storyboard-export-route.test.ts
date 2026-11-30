import { NextRequest } from 'next/server';

const getStoryboard = jest.fn();
let authenticated = true;
const download = jest.fn();

jest.mock('@/lib/auth/route-auth', () => ({
  withAuth: (handler: Function) => async (request: NextRequest, context: unknown) => {
    if (!authenticated) return Response.json({ error: 'unauthorized' }, { status: 401 });
    return handler(request, context, {
      user: { id: '44444444-4444-4444-8444-444444444444' },
      supabase: { storage: { from: () => ({ download }) } },
    });
  },
}));
jest.mock('@/lib/storyboard-system/storyboardService', () => ({
  getStoryboard: (...args: unknown[]) => getStoryboard(...args),
  StoryboardNotFoundError: class StoryboardNotFoundError extends Error {},
  StoryboardPermissionError: class StoryboardPermissionError extends Error {},
}));

import { GET } from '@/app/api/storyboards/[storyboardId]/export/route';

const STORYBOARD_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_ID = '22222222-2222-4222-8222-222222222222';
const path = `44444444-4444-4444-8444-444444444444/${PROJECT_ID}/storyboards/${STORYBOARD_ID}/shots/door/image.png`;

describe('Storyboard HTML export API', () => {
  beforeEach(() => {
    authenticated = true;
    getStoryboard.mockReset().mockResolvedValue({
      id: STORYBOARD_ID,
      project_id: PROJECT_ID,
      name: 'Door / Choice',
      content: {
        version: 1,
        name: 'Door / Choice',
        directorNotes: '',
        dialogue: [],
        characters: [],
        source: null,
        shots: [{
          id: 'door', sourceRowId: null, scene: 'Door', speaker: '', dialogue: 'Hello',
          durationSeconds: 1, cameraMovement: 'static', effects: [], branches: [],
          artwork: { path, mimeType: 'image/png' },
        }],
      },
    });
    download.mockReset().mockResolvedValue({
      data: new Blob([Buffer.from('png-bytes')], { type: 'image/png' }),
      error: null,
    });
  });

  it('downloads referenced project media and returns one self-contained HTML file', async () => {
    const response = await GET(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}/export`),
      { params: Promise.resolve({ storyboardId: STORYBOARD_ID }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('content-disposition')).toContain('Door _ Choice.html');
    expect(await response.text()).toContain(`data:image/png;base64,${Buffer.from('png-bytes').toString('base64')}`);
    expect(download).toHaveBeenCalledWith(path);
  });
});
