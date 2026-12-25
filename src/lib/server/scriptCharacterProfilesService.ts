import type { SupabaseClient } from '@supabase/supabase-js';
import { isUuid } from '@/lib/utils/uuid';

type ProfileInput = {
  id: string;
  name: string;
  appearance: string;
  avatarPreset?: string;
  hairColor?: string;
  clothingColor?: string;
  staging?: 'auto' | 'left' | 'right';
  sourceLibraryId?: string;
  sourceAssetId?: string;
};

export class ScriptCharacterProfileConflictError extends Error {}
export class ScriptCharacterProfileSourceError extends Error {}

async function assertScriptLibrary(
  supabase: SupabaseClient,
  projectId: string,
  scriptLibraryId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from('libraries')
    .select('id')
    .eq('id', scriptLibraryId)
    .eq('project_id', projectId)
    .eq('document_export_type', 'script')
    .maybeSingle();
  if (error || !data) throw new ScriptCharacterProfileSourceError('Script library not found');
}

export async function listScriptCharacterProfiles(
  supabase: SupabaseClient,
  input: { projectId: string; scriptLibraryId: string },
) {
  await assertScriptLibrary(supabase, input.projectId, input.scriptLibraryId);
  const [profilesResult, librariesResult] = await Promise.all([
    supabase
      .from('script_character_profiles')
      .select('id,name,appearance,avatar_preset,hair_color,clothing_color,staging,source_library_id,source_asset_id,portrait_asset_id')
      .eq('project_id', input.projectId)
      .eq('script_library_id', input.scriptLibraryId)
      .order('created_at', { ascending: true }),
    supabase
      .from('libraries')
      .select('id,name,document_export_type')
      .eq('project_id', input.projectId)
      .order('created_at', { ascending: true }),
  ]);
  if (profilesResult.error) throw profilesResult.error;
  if (librariesResult.error) throw librariesResult.error;

  const candidateLibraries = (librariesResult.data ?? []).filter((library) => (
    library.id !== input.scriptLibraryId && !library.document_export_type
  ));
  const candidateIds = candidateLibraries.map((library) => library.id);
  let assets: Array<{ id: string; library_id: string; name: string }> = [];
  if (candidateIds.length) {
    const assetsResult = await supabase
      .from('library_assets')
      .select('id,library_id,name')
      .in('library_id', candidateIds)
      .order('row_index', { ascending: true });
    if (assetsResult.error) throw assetsResult.error;
    assets = assetsResult.data ?? [];
  }

  return {
    characters: profilesResult.data ?? [],
    libraryTables: candidateLibraries.map((library) => ({
      id: library.id,
      name: library.name,
      characters: assets
        .filter((asset) => asset.library_id === library.id && asset.name.trim())
        .map((asset) => ({ id: asset.id, name: asset.name })),
    })).filter((library) => library.characters.length > 0),
  };
}

export async function saveScriptCharacterProfile(
  supabase: SupabaseClient,
  input: {
    projectId: string;
    scriptLibraryId: string;
    actorUserId: string;
    profile: ProfileInput;
  },
) {
  await assertScriptLibrary(supabase, input.projectId, input.scriptLibraryId);
  if (input.profile.sourceLibraryId || input.profile.sourceAssetId) {
    if (!input.profile.sourceLibraryId || !input.profile.sourceAssetId) {
      throw new ScriptCharacterProfileSourceError('Incomplete Library character source');
    }
    const { data: source, error } = await supabase
      .from('library_assets')
      .select('id,library_id,libraries!inner(project_id)')
      .eq('id', input.profile.sourceAssetId)
      .eq('library_id', input.profile.sourceLibraryId)
      .maybeSingle();
    const sourceProjectId = (source as { libraries?: { project_id?: string } } | null)?.libraries?.project_id;
    if (error || !source || sourceProjectId !== input.projectId) {
      throw new ScriptCharacterProfileSourceError('Library character source not found');
    }
  }

  const normalizedName = input.profile.name.trim();
  const lookup = supabase
    .from('script_character_profiles')
    .select('id')
    .eq('script_library_id', input.scriptLibraryId);
  const { data: existing, error: existingError } = await (isUuid(input.profile.id)
    ? lookup.eq('id', input.profile.id)
    : lookup.ilike('name', normalizedName.replace(/[\\%_]/g, '\\$&'))).maybeSingle();
  if (existingError) throw existingError;
  const values = {
    project_id: input.projectId,
    script_library_id: input.scriptLibraryId,
    name: normalizedName,
    appearance: input.profile.appearance.trim(),
    avatar_preset: input.profile.avatarPreset ?? 'man',
    hair_color: input.profile.hairColor ?? '#5a3722',
    clothing_color: input.profile.clothingColor ?? '#1593f5',
    staging: input.profile.staging ?? 'auto',
    source_library_id: input.profile.sourceLibraryId ?? null,
    source_asset_id: input.profile.sourceAssetId ?? null,
    created_by: input.actorUserId,
  };
  const query = existing
    ? supabase.from('script_character_profiles').update(values).eq('id', existing.id)
    : supabase.from('script_character_profiles').insert(values);
  const { data, error } = await query
    .select('id,name,appearance,avatar_preset,hair_color,clothing_color,staging,source_library_id,source_asset_id,portrait_asset_id')
    .single();
  if ((error as { code?: string } | null)?.code === '23505') {
    throw new ScriptCharacterProfileConflictError('Character already exists');
  }
  if (error || !data) throw error ?? new Error('Failed to save Script character');
  return data;
}
