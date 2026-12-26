jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('@/lib/server/storyboardArtwork', () => ({ generateCharacterReference: jest.fn() }));
jest.mock('@/lib/server/projectGameAssetUpload', () => ({ registerProjectGameAssetBuffer: jest.fn() }));

import type { SupabaseClient } from '@supabase/supabase-js';
import { generateCharacterReference } from './storyboardArtwork';
import { registerProjectGameAssetBuffer } from './projectGameAssetUpload';
import { saveScriptCharacterPortrait } from './scriptCharacterPortraitService';

const profile = {
  id: '11111111-1111-4111-8111-111111111111',
  project_id: '22222222-2222-4222-8222-222222222222',
  name: 'Sol', appearance: 'A fisher', avatar_preset: 'hat', hair_color: '#c98a35', clothing_color: '#15803d',
};

describe('Script character portrait persistence', () => {
  const single = jest.fn();
  const update = jest.fn();
  const query = { update, eq: jest.fn(), select: jest.fn(), single };
  const supabase = { from: jest.fn(() => query) } as unknown as SupabaseClient;

  beforeEach(() => {
    jest.clearAllMocks();
    query.eq.mockReturnValue(query);
    query.select.mockReturnValue(query);
    update.mockReturnValue(query);
    single.mockResolvedValue({ data: { ...profile, portrait_asset_id: 'asset-1' }, error: null });
    jest.mocked(generateCharacterReference).mockResolvedValue({ bytes: Buffer.from('png'), mimeType: 'image/png', width: 48, height: 80 });
    jest.mocked(registerProjectGameAssetBuffer).mockResolvedValue({
      assetId: 'asset-1', storagePath: 'private/sol.png', category: 'character', sha256: 'hash', width: 48, height: 80,
    });
  });

  it('generates with the saved appearance and registers an accounted project character asset', async () => {
    const result = await saveScriptCharacterPortrait({ supabase, actorUserId: 'actor', profile, signal: new AbortController().signal });
    expect(generateCharacterReference).toHaveBeenCalledWith(expect.objectContaining({
      characters: [expect.objectContaining({ id: profile.id, appearance: expect.stringContaining('A fisher') })],
    }), profile.id, { projectId: profile.project_id, actorUserId: 'actor' }, expect.any(AbortSignal));
    expect(registerProjectGameAssetBuffer).toHaveBeenCalledWith(expect.objectContaining({
      client: supabase, category: 'character', projectId: profile.project_id, bytes: Buffer.from('png'),
    }));
    expect(update).toHaveBeenCalledWith({ portrait_asset_id: 'asset-1' });
    expect(result.portrait_asset_id).toBe('asset-1');
  });

  it('validates and registers uploaded bytes without invoking image generation', async () => {
    const file = new File(['portrait'], 'sol.webp', { type: 'image/webp' });
    await saveScriptCharacterPortrait({ supabase, actorUserId: 'actor', profile, file, signal: new AbortController().signal });
    expect(generateCharacterReference).not.toHaveBeenCalled();
    expect(registerProjectGameAssetBuffer).toHaveBeenCalledWith(expect.objectContaining({
      fileName: 'sol.webp', mimeType: 'image/webp', bytes: Buffer.from('portrait'),
    }));
  });

  it('uses the authored appearance without conflicting placeholder gender or colors', async () => {
    const appearance = 'A tall woman with wavy golden hair';
    await saveScriptCharacterPortrait({
      supabase, actorUserId: 'actor',
      profile: { ...profile, appearance: `  ${appearance}  `, avatar_preset: 'man', hair_color: '#5a3722' },
      signal: new AbortController().signal,
    });

    expect(jest.mocked(generateCharacterReference).mock.calls[0][0].characters[0].appearance).toBe(appearance);
  });

  it('uses preset colors only as a fallback when there is no authored appearance', async () => {
    await saveScriptCharacterPortrait({
      supabase, actorUserId: 'actor', profile: { ...profile, appearance: '  ' },
      signal: new AbortController().signal,
    });

    const appearance = jest.mocked(generateCharacterReference).mock.calls[0][0].characters[0].appearance;
    expect(appearance).toContain('hat');
    expect(appearance).toContain('#c98a35');
    expect(appearance).toContain('#15803d');
    expect(appearance).not.toMatch(/silhouette/i);
  });

  it('does not replace the previous portrait when generation or registration fails', async () => {
    jest.mocked(registerProjectGameAssetBuffer).mockRejectedValue(new Error('Quota exceeded'));
    await expect(saveScriptCharacterPortrait({ supabase, actorUserId: 'actor', profile, signal: new AbortController().signal }))
      .rejects.toThrow('Quota exceeded');
    expect(update).not.toHaveBeenCalled();
  });
});
