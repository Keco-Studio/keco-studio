import { NextRequest } from 'next/server';
import { StoryboardImageGenerationError } from '@/lib/server/storyboardImageErrors';

const getUserProjectRole = jest.fn();
const saveScriptCharacterPortrait = jest.fn();
let authenticated = true;
const single = jest.fn();
const query = { select: jest.fn(), eq: jest.fn(), maybeSingle: single };
const download = jest.fn();
const supabase = { from: jest.fn(() => query), storage: { from: jest.fn(() => ({ download })) } };
jest.mock('@/lib/auth/route-auth', () => ({
  withAuth: (handler: Function, options: { unauthorizedResponse: () => Response }) => (request: NextRequest, context: unknown) => (
    authenticated ? handler(request, context, { supabase, user: { id: 'actor' } }) : options.unauthorizedResponse()
  ),
}));
jest.mock('@/lib/services/authorizationService', () => ({
  AuthorizationError: class AuthorizationError extends Error {},
  getUserProjectRole: (...args: unknown[]) => getUserProjectRole(...args),
}));
jest.mock('@/lib/server/scriptCharacterPortraitService', () => ({
  saveScriptCharacterPortrait: (...args: unknown[]) => saveScriptCharacterPortrait(...args),
}));
jest.mock('@/lib/server/storageQuota', () => ({ StorageQuotaError: class StorageQuotaError extends Error {} }));

import { GET, POST } from '@/app/api/script-character-profiles/[characterId]/portrait/route';

const characterId = '11111111-1111-4111-8111-111111111111';
const projectId = '22222222-2222-4222-8222-222222222222';
const context = { params: Promise.resolve({ characterId }) };
const profile = { id: characterId, project_id: projectId, name: 'Sol', portrait_asset_id: 'asset-1' };
function request(body: FormData | string = JSON.stringify({ action: 'generate' })) {
  return POST(new NextRequest(`https://example.test/api/script-character-profiles/${characterId}/portrait`, {
    method: 'POST', body, ...(typeof body === 'string' ? { headers: { 'content-type': 'application/json' } } : {}),
  }), context);
}

describe('Script character portrait API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    authenticated = true;
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    single.mockResolvedValue({ data: profile, error: null });
    getUserProjectRole.mockResolvedValue({ role: 'editor' });
    saveScriptCharacterPortrait.mockResolvedValue({ ...profile, portrait_asset_id: 'asset-2' });
  });

  it('requires authentication for reads and writes', async () => {
    authenticated = false;
    expect((await request()).status).toBe(401);
    expect((await GET(new NextRequest('https://example.test'), context)).status).toBe(401);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('rejects viewers before invoking a paid generator or uploading', async () => {
    getUserProjectRole.mockResolvedValue({ role: 'viewer' });
    expect((await request()).status).toBe(403);
    expect(saveScriptCharacterPortrait).not.toHaveBeenCalled();
  });

  it('validates character identities, JSON actions, and missing files before generation', async () => {
    expect((await POST(new NextRequest('https://example.test', { method: 'POST' }), {
      params: Promise.resolve({ characterId: 'not-a-uuid' }),
    })).status).toBe(400);
    expect((await request('{not-json')).status).toBe(400);
    expect((await request(JSON.stringify({ action: 'unrecognized' }))).status).toBe(400);
    expect((await request(new FormData())).status).toBe(400);
    expect(saveScriptCharacterPortrait).not.toHaveBeenCalled();
  });

  it('generates only for a visible character and returns the persisted portrait', async () => {
    const response = await request();
    expect(response.status).toBe(200);
    expect(saveScriptCharacterPortrait).toHaveBeenCalledWith(expect.objectContaining({ supabase, actorUserId: 'actor', profile, file: undefined }));
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    single.mockResolvedValueOnce({ data: null, error: null });
    expect((await request()).status).toBe(404);
    expect(saveScriptCharacterPortrait).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['IMAGE_SERVICE_UNAVAILABLE', 503],
    ['IMAGE_PROVIDER_NOT_CONFIGURED', 503],
    ['IMAGE_PROVIDER_QUOTA_EXCEEDED', 402],
    ['IMAGE_PROVIDER_RATE_LIMITED', 429],
    ['IMAGE_GENERATION_FORBIDDEN', 403],
  ] as const)('reports %s without losing the existing portrait', async (code, status) => {
    const error = new StoryboardImageGenerationError(code);
    saveScriptCharacterPortrait.mockRejectedValue(error);
    const response = await request();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({
      code, error: `${error.message} Your existing portrait was preserved.`,
    });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('keeps unknown failures generic rather than exposing upstream details', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      saveScriptCharacterPortrait.mockRejectedValue(new Error('secret upstream detail'));
      const response = await request();
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({
        error: 'Portrait request failed. Your existing portrait was preserved. Please retry.',
      });
    } finally {
      log.mockRestore();
    }
  });

  it('uses the public provider message even if an exception message contains upstream details', async () => {
    const error = new StoryboardImageGenerationError('IMAGE_PROVIDER_NOT_CONFIGURED');
    const publicMessage = error.message;
    error.message = 'secret upstream detail';
    saveScriptCharacterPortrait.mockRejectedValue(error);

    const response = await request();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      code: 'IMAGE_PROVIDER_NOT_CONFIGURED',
      error: `${publicMessage} Your existing portrait was preserved.`,
    });
  });

  it('uploads supported files and rejects disguised or non-image files', async () => {
    const form = new FormData();
    form.set('file', new File(['png'], 'sol.png', { type: 'image/png' }));
    expect((await request(form)).status).toBe(200);
    expect(saveScriptCharacterPortrait).toHaveBeenCalledWith(expect.objectContaining({ file: expect.any(File) }));
    form.set('file', new File(['text'], 'sol.txt', { type: 'image/png' }));
    expect((await request(form)).status).toBe(400);
    form.set('file', new File(['text'], 'sol.svg', { type: 'image/svg+xml' }));
    expect((await request(form)).status).toBe(400);
    expect(saveScriptCharacterPortrait).toHaveBeenCalledTimes(1);
  });

  it('serves private portrait bytes through a project-scoped asset lookup', async () => {
    single.mockResolvedValueOnce({ data: profile, error: null }).mockResolvedValueOnce({
      data: { storage_bucket: 'project-assets', storage_path: `actor/${projectId}/sol.png`, mime_type: 'image/png' }, error: null,
    });
    download.mockResolvedValue({ data: new Blob(['portrait']), error: null });
    const response = await GET(new NextRequest('https://example.test'), context);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('portrait');
    expect(query.eq).toHaveBeenCalledWith('project_id', projectId);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('never downloads a portrait with a foreign storage namespace', async () => {
    single.mockResolvedValueOnce({ data: profile, error: null }).mockResolvedValueOnce({
      data: { storage_bucket: 'project-assets', storage_path: 'actor/other-project/sol.png', mime_type: 'image/png' }, error: null,
    });
    expect((await GET(new NextRequest('https://example.test'), context)).status).toBe(404);
    expect(download).not.toHaveBeenCalled();
  });
});
