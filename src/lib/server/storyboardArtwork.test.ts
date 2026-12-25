jest.mock('server-only', () => ({}));

const completeLlm = jest.fn();
const invoke = jest.fn();

jest.mock('@/lib/agent/llm-client', () => ({
  completeLlm: (...args: unknown[]) => completeLlm(...args),
}));
jest.mock('@/lib/server/supabaseServiceRole', () => ({
  getSupabaseServiceRoleClient: () => ({ functions: { invoke } }),
}));

import {
  generateCharacterProfiles,
  generateCharacterReference,
  generateShotArtwork,
} from './storyboardArtwork';
import { parseStoryboardContent } from '@/lib/storyboard-system/schema';

const content = parseStoryboardContent({
  version: 1,
  name: 'Door',
  directorNotes: '',
  dialogue: [{ sourceRowId: 'a', speaker: 'Lin', text: 'Who is there?' }],
  source: null,
  characters: [{ id: 'lin', name: 'Lin', appearance: 'Yellow raincoat' }],
  shots: [{
    id: 'door', sourceRowId: 'a', scene: 'Hall', speaker: 'Lin', dialogue: 'Who is there?',
    durationSeconds: 3, cameraMovement: 'static', effects: [], branches: [],
  }],
});

describe('Storyboard artwork providers', () => {
  beforeEach(() => {
    completeLlm.mockReset();
    invoke.mockReset();
  });

  it('extracts reusable character profiles with stable existing identities', async () => {
    completeLlm.mockResolvedValue(JSON.stringify({
      characters: [
        { name: 'Lin', appearance: 'Older keeper in a yellow raincoat' },
        { name: 'Yu', appearance: 'Courier with a blue satchel' },
      ],
    }));

    const profiles = await generateCharacterProfiles(
      content,
      'Keep author details',
      new AbortController().signal,
    );

    expect(profiles).toEqual([
      { id: 'lin', name: 'Lin', appearance: 'Older keeper in a yellow raincoat' },
      expect.objectContaining({ id: expect.stringMatching(/^character-/), name: 'Yu' }),
    ]);
  });

  it('returns PNG bytes for a character reference and a selected shot', async () => {
    invoke.mockResolvedValue({
      data: { image: { base64: 'iVBORw0KGgoAAA==' } },
      error: null,
    });
    const scope = { projectId: 'project-1', actorUserId: 'user-1' };
    const reference = await generateCharacterReference(
      content,
      'lin',
      scope,
      new AbortController().signal,
    );
    const artwork = await generateShotArtwork(
      content,
      'door',
      'Rain outside',
      scope,
      new AbortController().signal,
    );

    expect(reference).toMatchObject({ mimeType: 'image/png', width: 48, height: 80 });
    expect(artwork).toMatchObject({
      image: { mimeType: 'image/png', width: 192, height: 112 },
      visibleCharacterIds: ['lin'],
    });
    expect(invoke).toHaveBeenNthCalledWith(1, 'pixellab-character', {
      body: expect.objectContaining({
        operation: 'storyboard_image',
        projectId: 'project-1',
        actorUserId: 'user-1',
        width: 48,
        height: 80,
        noBackground: true,
      }),
    });
    expect(invoke).toHaveBeenNthCalledWith(2, 'pixellab-character', {
      body: expect.objectContaining({
        operation: 'storyboard_image',
        projectId: 'project-1',
        actorUserId: 'user-1',
        width: 192,
        height: 112,
        noBackground: false,
      }),
    });
  });

  it.each([
    { status: 503, payload: { message: 'name resolution failed' }, code: 'IMAGE_SERVICE_UNAVAILABLE', expectedStatus: 503, message: /start or deploy.*pixellab-character/i },
    { status: 502, payload: { code: 'pixellab_not_configured' }, code: 'IMAGE_PROVIDER_NOT_CONFIGURED', expectedStatus: 503, message: /PixelLab API token/ },
    { status: 502, payload: { code: 'pixellab_quota_exceeded' }, code: 'IMAGE_PROVIDER_QUOTA_EXCEEDED', expectedStatus: 402, message: /credits/i },
    { status: 502, payload: { code: 'pixellab_rate_limited' }, code: 'IMAGE_PROVIDER_RATE_LIMITED', expectedStatus: 429, message: /wait/i },
    { status: 403, payload: { code: 'authorization_failed' }, code: 'IMAGE_GENERATION_FORBIDDEN', expectedStatus: 403, message: /not authorized/i },
    { status: 502, payload: { code: 'pixellab_upstream', error: 'secret upstream detail' }, code: 'IMAGE_GENERATION_FAILED', expectedStatus: 502, message: /retry/i },
  ])('maps image function errors to actionable safe errors for $code', async ({ status, payload, code, expectedStatus, message }) => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response(JSON.stringify(payload), { status }) } });
    await expect(generateCharacterReference(content, 'lin', {
      projectId: 'project-1', actorUserId: 'user-1',
    }, new AbortController().signal)).rejects.toMatchObject({
      code, status: expectedStatus, message: expect.stringMatching(message),
    });
  });

  it('identifies an unreachable image function without exposing transport details', async () => {
    invoke.mockResolvedValue({ data: null, error: { name: 'FunctionsFetchError', message: 'secret upstream detail' } });
    await expect(generateCharacterReference(content, 'lin', {
      projectId: 'project-1', actorUserId: 'user-1',
    }, new AbortController().signal)).rejects.toMatchObject({
      code: 'IMAGE_SERVICE_UNAVAILABLE', status: 503,
      message: expect.stringMatching(/start or deploy.*pixellab-character/i),
    });
  });
});
