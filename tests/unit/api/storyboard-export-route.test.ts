import { NextRequest } from 'next/server';

const getStoryboard = jest.fn();
let authenticated = true;
const download = jest.fn();
const maybeSingle = jest.fn();
const query = { select: jest.fn(), eq: jest.fn(), maybeSingle };
let storyboard: { name: string; [key: string]: unknown };

jest.mock('@/lib/auth/route-auth', () => ({
  withAuth: (handler: Function) => async (request: NextRequest, context: unknown) => {
    if (!authenticated) return Response.json({ error: 'unauthorized' }, { status: 401 });
    return handler(request, context, {
      user: { id: '44444444-4444-4444-8444-444444444444' },
      supabase: { from: () => query, storage: { from: () => ({ download }) } },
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
const secondPath = `44444444-4444-4444-8444-444444444444/${PROJECT_ID}/storyboards/${STORYBOARD_ID}/shots/window/image.png`;
const characterPath = `44444444-4444-4444-8444-444444444444/${PROJECT_ID}/storyboards/${STORYBOARD_ID}/characters/visitor/image.png`;

describe('Storyboard HTML export API', () => {
  beforeEach(() => {
    authenticated = true;
    storyboard = {
      id: STORYBOARD_ID,
      project_id: PROJECT_ID,
      name: 'Door / Choice',
      content: {
        version: 1,
        name: 'Door / Choice',
        directorNotes: '',
        dialogue: [],
        characters: [{
          id: 'visitor', name: 'Visitor', appearance: 'Blue coat',
          reference: { path: characterPath, mimeType: 'image/png' },
        }],
        source: null,
        shots: [
          {
            id: 'door', sourceRowId: null, scene: 'Door', speaker: '', dialogue: 'Hello',
            durationSeconds: 1, cameraMovement: 'static', effects: [], branches: [],
            artwork: { path, mimeType: 'image/png' },
          },
          {
            id: 'window', sourceRowId: null, scene: 'Window', speaker: '', dialogue: 'Goodbye',
            durationSeconds: 1, cameraMovement: 'pan-left', effects: [], branches: [],
            artwork: { path: secondPath, mimeType: 'image/png' },
          },
        ],
      },
    };
    getStoryboard.mockReset().mockImplementation(async () => storyboard);
    download.mockReset().mockResolvedValue({
      data: new Blob([Buffer.from('png-bytes')], { type: 'image/png' }),
      error: null,
    });
    query.select.mockReset().mockReturnValue(query);
    query.eq.mockReset().mockReturnValue(query);
    maybeSingle.mockReset();
  });

  function linkSharedPortrait() {
    storyboard.source_script_library_id = '77777777-7777-4777-8777-777777777777';
    const content = storyboard.content as { characters: unknown[] };
    content.characters = [{
      id: 'visitor', name: 'Visitor', appearance: 'Blue coat',
      scriptCharacterId: '66666666-6666-4666-8666-666666666666',
    }];
    maybeSingle.mockResolvedValueOnce({ data: { portrait_asset_id: 'portrait-asset' }, error: null });
    maybeSingle.mockResolvedValueOnce({ data: {
      storage_bucket: 'project-assets', storage_path: `actor/${PROJECT_ID}/character/portrait.png`, mime_type: 'image/png',
    }, error: null });
  }

  it('serves an already generated Script portrait for a linked Storyboard character', async () => {
    linkSharedPortrait();
    const response = await GET(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}/export?characterId=visitor`),
      { params: Promise.resolve({ storyboardId: STORYBOARD_ID }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(Buffer.from('png-bytes'));
    expect(query.eq).toHaveBeenCalledWith('project_id', PROJECT_ID);
    expect(query.eq).toHaveBeenCalledWith('script_library_id', '77777777-7777-4777-8777-777777777777');
    expect(download).toHaveBeenCalledWith(`actor/${PROJECT_ID}/character/portrait.png`);
  });

  it('embeds reused Script portraits in the self-contained export', async () => {
    linkSharedPortrait();
    const response = await GET(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}/export`),
      { params: Promise.resolve({ storyboardId: STORYBOARD_ID }) },
    );

    expect(response.status).toBe(200);
    expect(download).toHaveBeenCalledWith(`actor/${PROJECT_ID}/character/portrait.png`);
    const html = await response.text();
    const player = JSON.parse(/const board=(.*?);document.title/.exec(html)![1]);
    expect(player.characters[0].reference.dataUrl).toBe(`data:image/png;base64,${Buffer.from('png-bytes').toString('base64')}`);
  });

  it('does not serve a linked portrait outside the Storyboard project', async () => {
    linkSharedPortrait();
    maybeSingle.mockReset()
      .mockResolvedValueOnce({ data: { portrait_asset_id: 'portrait-asset' }, error: null })
      .mockResolvedValueOnce({ data: {
        storage_bucket: 'project-assets', storage_path: 'actor/other-project/portrait.png', mime_type: 'image/png',
      }, error: null });
    const response = await GET(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}/export?characterId=visitor`),
      { params: Promise.resolve({ storyboardId: STORYBOARD_ID }) },
    );

    expect(response.status).toBe(404);
    expect(download).not.toHaveBeenCalled();
  });

  it('does not export a missing shared portrait as an empty reference', async () => {
    linkSharedPortrait();
    maybeSingle.mockReset().mockResolvedValue({ data: null, error: null });
    const response = await GET(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}/export`),
      { params: Promise.resolve({ storyboardId: STORYBOARD_ID }) },
    );

    expect(response.status).toBe(502);
    expect(download).not.toHaveBeenCalled();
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

  it('returns a self-contained single-shot preview when shotId is provided', async () => {
    const response = await GET(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}/export?shotId=door`),
      { params: Promise.resolve({ storyboardId: STORYBOARD_ID }) },
    );

    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('Hello');
    expect(html).not.toContain('Goodbye');
    expect(download).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith(path);
    expect(download).not.toHaveBeenCalledWith(secondPath);
  });

  it('returns only the requested private character reference image', async () => {
    const response = await GET(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}/export?characterId=visitor`),
      { params: Promise.resolve({ storyboardId: STORYBOARD_ID }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(Buffer.from('png-bytes'));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith(characterPath);
  });

  it('returns only the requested authenticated shot artwork for strip thumbnails', async () => {
    const response = await GET(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}/export?shotImageId=door`),
      { params: Promise.resolve({ storyboardId: STORYBOARD_ID }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(Buffer.from('png-bytes'));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith(path);
  });

  it('returns preview HTML when the Storyboard name contains Unicode characters', async () => {
    storyboard.name = 'Convenience Store – Conversation';

    const response = await GET(
      new NextRequest(`https://example.test/api/storyboards/${STORYBOARD_ID}/export?shotId=door`),
      { params: Promise.resolve({ storyboardId: STORYBOARD_ID }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="Storyboard.html"; filename*=UTF-8\'\'Convenience%20Store%20%E2%80%93%20Conversation.html',
    );
  });
});
