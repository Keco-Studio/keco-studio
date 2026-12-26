import type { SupabaseClient } from '@supabase/supabase-js';
import {
  parseStoryboardContent,
  type StoryboardContent,
} from './schema';

export type StoryboardRow = {
  id: string;
  project_id: string;
  folder_id: string | null;
  name: string;
  source_script_library_id: string | null;
  source_version: string | null;
  source_fingerprint: string | null;
  content: StoryboardContent;
  revision: number;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export class StoryboardConflictError extends Error {
  constructor() {
    super('Storyboard revision conflict');
    this.name = 'StoryboardConflictError';
  }
}

export class StoryboardNotFoundError extends Error {
  constructor() {
    super('Storyboard not found');
    this.name = 'StoryboardNotFoundError';
  }
}

export class StoryboardPermissionError extends Error {
  constructor() {
    super('Storyboard access denied');
    this.name = 'StoryboardPermissionError';
  }
}

function codeOf(error: unknown): string | undefined {
  return (error as { code?: string } | null)?.code;
}

function mapDatabaseError(error: unknown): never {
  const code = codeOf(error);
  if (code === 'SB409') throw new StoryboardConflictError();
  if (code === 'P0002' || code === 'PGRST116') {
    throw new StoryboardNotFoundError();
  }
  if (code === '42501') throw new StoryboardPermissionError();
  throw error;
}

function parseRow(input: unknown): StoryboardRow {
  const row = input as Omit<StoryboardRow, 'content'> & { content: unknown };
  if (!row?.id || !row.project_id || !row.name) {
    throw new StoryboardNotFoundError();
  }
  return { ...row, content: parseStoryboardContent(row.content) };
}

export async function listStoryboards(
  supabase: SupabaseClient,
  projectId: string,
): Promise<StoryboardRow[]> {
  const { data, error } = await supabase
    .from('storyboards')
    .select('*')
    .eq('project_id', projectId)
    .order('updated_at', { ascending: false });
  if (error) mapDatabaseError(error);
  return (data ?? []).map(parseRow);
}

export async function getStoryboard(
  supabase: SupabaseClient,
  storyboardId: string,
): Promise<StoryboardRow> {
  const { data, error } = await supabase
    .from('storyboards')
    .select('*')
    .eq('id', storyboardId)
    .maybeSingle();
  if (error) mapDatabaseError(error);
  if (!data) throw new StoryboardNotFoundError();
  return parseRow(data);
}

export async function createStoryboard(
  supabase: SupabaseClient,
  input: {
    projectId: string;
    folderId: string | null;
    name: string;
    createdBy: string;
    content?: unknown;
  },
): Promise<StoryboardRow> {
  const content = parseStoryboardContent(input.content ?? {
    version: 1,
    name: input.name,
    directorNotes: '',
    dialogue: [],
    characters: [],
    shots: [],
    source: null,
  });
  const { data, error } = await supabase
    .from('storyboards')
    .insert({
      project_id: input.projectId,
      folder_id: input.folderId,
      name: content.name,
      content,
      source_script_library_id: content.source?.libraryId ?? null,
      source_version: content.source?.flowVersion ?? null,
      source_fingerprint: content.source?.fingerprint ?? null,
      created_by: input.createdBy,
    })
    .select('*')
    .single();
  if (error) mapDatabaseError(error);
  return parseRow(data);
}

export async function createScriptStoryboard(
  supabase: SupabaseClient,
  input: {
    projectId: string;
    folderId: string | null;
    name: string;
    scriptLibraryId: string;
    content: unknown;
  },
): Promise<{ storyboard: StoryboardRow; reused: boolean }> {
  const content = parseStoryboardContent(input.content);
  const { data, error } = await supabase.rpc('create_script_storyboard_idempotent', {
    p_project_id: input.projectId,
    p_folder_id: input.folderId,
    p_name: input.name,
    p_script_library_id: input.scriptLibraryId,
    p_content: content,
  });
  if (error) mapDatabaseError(error);
  const result = data as { storyboard?: unknown; reused?: unknown } | null;
  if (!result?.storyboard || typeof result.reused !== 'boolean') {
    throw new StoryboardNotFoundError();
  }
  return {
    storyboard: parseRow(result.storyboard),
    reused: result.reused,
  };
}

export async function saveStoryboard(
  supabase: SupabaseClient,
  input: {
    storyboardId: string;
    revision: number;
    content: unknown;
  },
): Promise<StoryboardRow> {
  const content = parseStoryboardContent(input.content);
  const { data, error } = await supabase.rpc('save_storyboard', {
    p_storyboard_id: input.storyboardId,
    p_expected_revision: input.revision,
    p_content: content,
  });
  if (error) mapDatabaseError(error);
  return parseRow(data);
}

export async function updateStoryboardMetadata(
  supabase: SupabaseClient,
  input: {
    storyboardId: string;
    revision: number;
    name: string;
    folderId: string | null;
  },
): Promise<StoryboardRow> {
  const { data, error } = await supabase.rpc('update_storyboard_metadata', {
    p_storyboard_id: input.storyboardId,
    p_expected_revision: input.revision,
    p_name: input.name,
    p_folder_id: input.folderId,
  });
  if (error) mapDatabaseError(error);
  return parseRow(data);
}

export async function deleteStoryboard(
  supabase: SupabaseClient,
  storyboardId: string,
): Promise<void> {
  const existing = await getStoryboard(supabase, storyboardId);
  const { error } = await supabase
    .from('storyboards')
    .delete()
    .eq('id', existing.id);
  if (error) mapDatabaseError(error);
}
