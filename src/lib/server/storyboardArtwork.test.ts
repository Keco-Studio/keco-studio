jest.mock('server-only', () => ({}));

const completeLlm = jest.fn();
const outboundFetch = jest.fn();

jest.mock('@/lib/agent/llm-client', () => ({
  completeLlm: (...args: unknown[]) => completeLlm(...args),
}));
jest.mock('@/lib/agent/outbound-http', () => ({
  outboundFetch: (...args: unknown[]) => outboundFetch(...args),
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
    outboundFetch.mockReset();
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
    const previous = process.env.PIXELLAB_API_KEY;
    process.env.PIXELLAB_API_KEY = 'test';
    outboundFetch.mockImplementation(async () =>
      Response.json({ image: { base64: 'iVBORw0KGgoAAA==' } }));
    try {
      const reference = await generateCharacterReference(
        content,
        'lin',
        new AbortController().signal,
      );
      const artwork = await generateShotArtwork(
        content,
        'door',
        'Rain outside',
        new AbortController().signal,
      );

      expect(reference).toMatchObject({ mimeType: 'image/png', width: 48, height: 80 });
      expect(artwork).toMatchObject({
        image: { mimeType: 'image/png', width: 192, height: 112 },
        visibleCharacterIds: ['lin'],
      });
      expect(outboundFetch).toHaveBeenCalledTimes(2);
    } finally {
      if (previous === undefined) delete process.env.PIXELLAB_API_KEY;
      else process.env.PIXELLAB_API_KEY = previous;
    }
  });
});
