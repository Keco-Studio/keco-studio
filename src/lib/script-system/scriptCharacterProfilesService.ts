import type { ScriptDialogueCharacter } from './scriptDialogueBlocks';
import type {
  ScriptCharacterLibraryTable,
  ScriptCharacterProfile,
} from '@/components/script-system/ScriptCharacterPicker';

export type ScriptCharacterProfileRow = {
  id: string;
  name: string;
  appearance: string;
  avatar_preset: string;
  hair_color: string;
  clothing_color: string;
  staging: 'auto' | 'left' | 'right';
  source_library_id: string | null;
  source_asset_id: string | null;
  portrait_asset_id?: string | null;
};

export function profileFromScriptCharacterRow(
  row: ScriptCharacterProfileRow,
): ScriptCharacterProfile {
  return {
    id: row.id,
    name: row.name,
    appearance: row.appearance,
    avatarPreset: row.avatar_preset,
    hairColor: row.hair_color,
    clothingColor: row.clothing_color,
    staging: row.staging,
    ...(row.source_library_id ? { sourceLibraryId: row.source_library_id } : {}),
    ...(row.source_asset_id ? { sourceAssetId: row.source_asset_id } : {}),
    ...(row.portrait_asset_id ? {
      portraitUrl: `/api/script-character-profiles/${encodeURIComponent(row.id)}/portrait?assetId=${encodeURIComponent(row.portrait_asset_id)}`,
    } : {}),
  };
}

export function mergeScriptCharacterProfiles(
  profiles: ScriptCharacterProfile[],
  speakers: ScriptDialogueCharacter[],
): ScriptCharacterProfile[] {
  const merged = [...profiles];
  const names = new Set(profiles.map((profile) => profile.name.trim().toLowerCase()));
  for (const speaker of speakers) {
    const normalized = speaker.name.trim().toLowerCase();
    if (!normalized || normalized === 'narrator' || names.has(normalized)) continue;
    merged.push({
      id: `speaker:${speaker.name}`,
      name: speaker.name,
      appearance: '',
    });
    names.add(normalized);
  }
  return merged;
}

export async function loadScriptCharacterProfiles(
  projectId: string,
  scriptLibraryId: string,
): Promise<{
  profiles: ScriptCharacterProfile[];
  libraryTables: ScriptCharacterLibraryTable[];
}> {
  const response = await fetch(
    `/api/script-character-profiles?projectId=${encodeURIComponent(projectId)}&scriptLibraryId=${encodeURIComponent(scriptLibraryId)}`,
    { cache: 'no-store' },
  );
  if (!response.ok) throw new Error('Failed to load Script characters');
  const body = await response.json() as {
    characters?: ScriptCharacterProfileRow[];
    libraryTables?: ScriptCharacterLibraryTable[];
  };
  return {
    profiles: (body.characters ?? []).map(profileFromScriptCharacterRow),
    libraryTables: body.libraryTables ?? [],
  };
}

export async function saveScriptCharacterProfile(
  projectId: string,
  scriptLibraryId: string,
  profile: ScriptCharacterProfile,
): Promise<ScriptCharacterProfile> {
  const response = await fetch('/api/script-character-profiles', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ projectId, scriptLibraryId, profile }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || 'Failed to save Script character');
  }
  const body = await response.json() as { character: ScriptCharacterProfileRow };
  return profileFromScriptCharacterRow(body.character);
}

export async function saveScriptCharacterPortrait(
  characterId: string,
  file?: File,
): Promise<ScriptCharacterProfile> {
  const form = file ? new FormData() : undefined;
  if (file) form!.set('file', file);
  const response = await fetch(`/api/script-character-profiles/${encodeURIComponent(characterId)}/portrait`, {
    method: 'POST',
    ...(form ? { body: form } : {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'generate' }),
    }),
  });
  const body = await response.json().catch(() => null) as { character?: ScriptCharacterProfileRow; error?: string } | null;
  if (!response.ok || !body?.character) throw new Error(body?.error || 'Failed to save character portrait');
  return profileFromScriptCharacterRow(body.character);
}
