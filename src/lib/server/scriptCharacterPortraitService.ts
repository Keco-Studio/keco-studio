import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { parseStoryboardContent } from '@/lib/storyboard-system/schema';
import { generateCharacterReference } from './storyboardArtwork';
import { registerProjectGameAssetBuffer } from './projectGameAssetUpload';

export type ScriptPortraitProfile = {
  id: string;
  project_id: string;
  name: string;
  appearance: string;
  avatar_preset: string;
  hair_color: string;
  clothing_color: string;
};

export async function saveScriptCharacterPortrait(input: {
  supabase: SupabaseClient;
  actorUserId: string;
  profile: ScriptPortraitProfile;
  file?: File;
  signal: AbortSignal;
}) {
  const { profile } = input;
  const generated = input.file ? null : await generateCharacterReference(parseStoryboardContent({
    version: 1,
    name: profile.name,
    characters: [{
      id: profile.id,
      name: profile.name,
      appearance: profile.appearance.trim()
        || `${profile.avatar_preset} character, hair color ${profile.hair_color}, clothing color ${profile.clothing_color}.`,
    }],
  }), profile.id, { projectId: profile.project_id, actorUserId: input.actorUserId }, input.signal);
  const asset = await registerProjectGameAssetBuffer({
    client: input.supabase,
    userId: input.actorUserId,
    projectId: profile.project_id,
    category: 'character',
    fileName: input.file?.name ?? `character-${profile.id}.png`,
    mimeType: input.file?.type ?? 'image/png',
    bytes: input.file ? Buffer.from(await input.file.arrayBuffer()) : generated!.bytes,
  });
  const { data, error } = await input.supabase.from('script_character_profiles')
    .update({ portrait_asset_id: asset.assetId })
    .eq('id', profile.id)
    .eq('project_id', profile.project_id)
    .select('id,name,appearance,avatar_preset,hair_color,clothing_color,staging,source_library_id,source_asset_id,portrait_asset_id')
    .single();
  if (error || !data) throw new Error('Portrait is in Art Resource, but linking it to the character failed. Please retry.');
  return data;
}
