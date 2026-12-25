import type { ScriptDialogueCharacter } from './scriptDialogueBlocks';
import {
  mergeScriptCharacterProfiles,
  profileFromScriptCharacterRow,
} from './scriptCharacterProfilesService';

const speakers: ScriptDialogueCharacter[] = [
  { name: 'Mara', letter: 'M', color: 'blue', speechType: '1' },
  { name: 'Ivo', letter: 'I', color: 'pink', speechType: '2' },
  { name: 'Narrator', letter: 'N', color: 'gray', speechType: '3' },
];

describe('script character profiles', () => {
  it('restores an authenticated portrait URL after reloading a saved profile', () => {
    const profile = profileFromScriptCharacterRow({
      id: 'profile-1', name: 'Mara', appearance: 'Field coat', avatar_preset: 'lass',
      hair_color: '#26202b', clothing_color: '#15803d', staging: 'right',
      source_library_id: null, source_asset_id: null,
      ...{ portrait_asset_id: 'asset-1' },
    });
    expect(profile).toEqual(expect.objectContaining({
      portraitUrl: '/api/script-character-profiles/profile-1/portrait?assetId=asset-1',
    }));
  });

  it('maps persisted rows without losing avatar appearance fields', () => {
    expect(profileFromScriptCharacterRow({
      id: 'profile-1',
      name: 'Mara',
      appearance: 'Field coat',
      avatar_preset: 'lass',
      hair_color: '#26202b',
      clothing_color: '#15803d',
      staging: 'right',
      source_library_id: null,
      source_asset_id: null,
    })).toEqual({
      id: 'profile-1',
      name: 'Mara',
      appearance: 'Field coat',
      avatarPreset: 'lass',
      hairColor: '#26202b',
      clothingColor: '#15803d',
      staging: 'right',
    });
  });

  it('merges persisted cast profiles with row-derived speakers and excludes Narrator', () => {
    const profiles = [{
      id: 'profile-1',
      name: 'Mara',
      appearance: 'Field coat',
      avatarPreset: 'lass',
      hairColor: '#26202b',
      clothingColor: '#15803d',
      staging: 'right' as const,
    }, {
      id: 'profile-2',
      name: 'Sol',
      appearance: 'Hat',
    }];

    expect(mergeScriptCharacterProfiles(profiles, speakers).map((profile) => profile.name))
      .toEqual(['Mara', 'Sol', 'Ivo']);
    expect(mergeScriptCharacterProfiles(profiles, speakers)[0]).toEqual(profiles[0]);
  });
});
