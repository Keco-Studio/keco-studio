import type { SupabaseClient } from '@supabase/supabase-js';
import type { StoryboardContent } from './schema';
import { createTemplateSnapshot } from './templates';

export type StoryboardTemplateRow = {
  id: string;
  project_id: string;
  name: string;
  content: StoryboardContent;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export class StoryboardTemplateConflictError extends Error {
  constructor() {
    super('A template with this name already exists');
    this.name = 'StoryboardTemplateConflictError';
  }
}

function mapError(error: unknown): never {
  if ((error as { code?: string } | null)?.code === '23505') {
    throw new StoryboardTemplateConflictError();
  }
  throw error;
}

export async function listStoryboardTemplates(
  supabase: SupabaseClient,
  projectId: string,
): Promise<StoryboardTemplateRow[]> {
  const { data, error } = await supabase
    .from('storyboard_templates')
    .select('*')
    .eq('project_id', projectId)
    .order('updated_at', { ascending: false });
  if (error) mapError(error);
  return (data ?? []) as StoryboardTemplateRow[];
}

export async function createStoryboardTemplate(
  supabase: SupabaseClient,
  input: {
    projectId: string;
    createdBy: string;
    name: string;
    content: StoryboardContent;
  },
): Promise<StoryboardTemplateRow> {
  const content = createTemplateSnapshot(input.content, input.name);
  const { data, error } = await supabase
    .from('storyboard_templates')
    .insert({
      project_id: input.projectId,
      created_by: input.createdBy,
      name: content.name,
      content,
    })
    .select('*')
    .single();
  if (error) mapError(error);
  return data as StoryboardTemplateRow;
}

export async function overwriteStoryboardTemplate(
  supabase: SupabaseClient,
  input: { templateId: string; name: string; content: StoryboardContent },
): Promise<StoryboardTemplateRow> {
  const content = createTemplateSnapshot(input.content, input.name);
  const { data, error } = await supabase
    .from('storyboard_templates')
    .update({ name: content.name, content })
    .eq('id', input.templateId)
    .select('*')
    .single();
  if (error) mapError(error);
  return data as StoryboardTemplateRow;
}

export async function deleteStoryboardTemplate(
  supabase: SupabaseClient,
  templateId: string,
) {
  const { error } = await supabase
    .from('storyboard_templates')
    .delete()
    .eq('id', templateId);
  if (error) mapError(error);
}
