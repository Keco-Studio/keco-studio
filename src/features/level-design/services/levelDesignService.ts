import type { SupabaseClient } from '@supabase/supabase-js';
import { listProjects } from '@/lib/services/projectService';
import {
  LevelDesignSceneV1Schema,
  type LevelDesignSceneV1,
} from '../model/scene';

export type LevelDesignProject = { id: string; name: string };
export type LevelDesignRole = 'admin' | 'editor' | 'viewer';
export type LevelDesignDraft = {
  id: string;
  projectId: string;
  name: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};
export type LevelDesignPage = {
  id: string;
  draftId: string;
  name: string;
  position: number;
  scene: LevelDesignSceneV1;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

type ServiceCode = 'CONFLICT' | 'LAST_PAGE' | 'PERMISSION' | 'INVALID_SCENE' | 'INVALID_NAME' | 'NOT_FOUND' | 'UNKNOWN';

export class LevelDesignServiceError extends Error {
  constructor(public readonly code: ServiceCode, message: string) {
    super(message);
    this.name = 'LevelDesignServiceError';
  }
}

function serviceError(error: unknown): LevelDesignServiceError {
  if (error instanceof LevelDesignServiceError) return error;
  const value = error as { code?: string; message?: string } | null;
  const message = value?.message ?? 'Level Design request failed.';
  if (value?.code === '40001' || message.includes('LEVEL_DESIGN_CONFLICT')) {
    return new LevelDesignServiceError('CONFLICT', 'This page changed elsewhere.');
  }
  if (message.includes('LEVEL_DESIGN_LAST_PAGE')) {
    return new LevelDesignServiceError('LAST_PAGE', 'A draft must keep at least one page.');
  }
  if (value?.code === '42501' || message.includes('PERMISSION_DENIED')) {
    return new LevelDesignServiceError('PERMISSION', 'You do not have permission to edit this draft.');
  }
  if (message.includes('INVALID_SCENE')) {
    return new LevelDesignServiceError('INVALID_SCENE', 'The level scene is invalid.');
  }
  if (message.includes('INVALID_NAME') || value?.code === '23505') {
    return new LevelDesignServiceError('INVALID_NAME', 'Use a unique name between 1 and 160 characters.');
  }
  if (value?.code === 'P0002' || message.includes('NOT_FOUND')) {
    return new LevelDesignServiceError('NOT_FOUND', 'The requested level draft no longer exists.');
  }
  return new LevelDesignServiceError('UNKNOWN', message);
}

function one<T>(value: T | T[] | null): T {
  const result = Array.isArray(value) ? value[0] : value;
  if (!result) throw new LevelDesignServiceError('NOT_FOUND', 'The requested item was not returned.');
  return result;
}

function parseDraft(value: unknown): LevelDesignDraft {
  const row = value as Record<string, unknown>;
  if (!row || typeof row.id !== 'string' || typeof row.project_id !== 'string' || typeof row.name !== 'string') {
    throw new LevelDesignServiceError('UNKNOWN', 'The draft response was malformed.');
  }
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    createdBy: String(row.created_by ?? ''),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

function parsePage(value: unknown): LevelDesignPage {
  const row = value as Record<string, unknown>;
  const parsed = LevelDesignSceneV1Schema.safeParse(row?.scene);
  if (!row || typeof row.id !== 'string' || typeof row.draft_id !== 'string' || typeof row.name !== 'string'
    || typeof row.position !== 'number' || typeof row.revision !== 'number' || !parsed.success) {
    throw new LevelDesignServiceError(
      parsed.success ? 'UNKNOWN' : 'INVALID_SCENE',
      parsed.success ? 'The page response was malformed.' : 'The stored level scene is invalid.',
    );
  }
  return {
    id: row.id,
    draftId: row.draft_id,
    name: row.name,
    position: row.position,
    scene: parsed.data,
    revision: row.revision,
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

export function createLevelDesignService(supabase: SupabaseClient) {
  async function rpc<T>(name: string, params: Record<string, unknown>): Promise<T> {
    const { data, error } = await supabase.rpc(name, params);
    if (error) throw serviceError(error);
    return one(data as T | T[] | null);
  }

  return {
    async listProjects(userId: string): Promise<LevelDesignProject[]> {
      return (await listProjects(supabase, userId)).map((project) => ({ id: project.id, name: project.name }));
    },
    async getProjectRole(projectId: string, userId: string): Promise<LevelDesignRole> {
      const { data, error } = await supabase.from('project_collaborators').select('role')
        .eq('project_id', projectId).eq('user_id', userId).not('accepted_at', 'is', null).maybeSingle();
      if (error) throw serviceError(error);
      return data?.role === 'viewer' ? 'viewer' : data?.role === 'editor' ? 'editor' : 'admin';
    },
    async listDrafts(projectId: string): Promise<LevelDesignDraft[]> {
      const { data, error } = await supabase.from('level_design_drafts').select('*')
        .eq('project_id', projectId).order('updated_at', { ascending: false });
      if (error) throw serviceError(error);
      return (data ?? []).map(parseDraft);
    },
    async loadDraft(draftId: string): Promise<{ draft: LevelDesignDraft; pages: LevelDesignPage[] }> {
      const [draftResult, pagesResult] = await Promise.all([
        supabase.from('level_design_drafts').select('*').eq('id', draftId).single(),
        supabase.from('level_design_pages').select('*').eq('draft_id', draftId).order('position'),
      ]);
      if (draftResult.error) throw serviceError(draftResult.error);
      if (pagesResult.error) throw serviceError(pagesResult.error);
      return { draft: parseDraft(draftResult.data), pages: (pagesResult.data ?? []).map(parsePage) };
    },
    async createDraft(projectId: string, name: string) {
      const result = await rpc<Record<string, unknown>>('create_level_design_draft', {
        p_project_id: projectId, p_name: name.trim(),
      });
      return { draft: parseDraft(result.draft), page: parsePage(result.page) };
    },
    async renameDraft(draftId: string, name: string): Promise<LevelDesignDraft> {
      const { data, error } = await supabase.from('level_design_drafts').update({ name: name.trim() })
        .eq('id', draftId).select('*').single();
      if (error) throw serviceError(error);
      return parseDraft(data);
    },
    async deleteDraft(draftId: string): Promise<void> {
      const { error } = await supabase.from('level_design_drafts').delete().eq('id', draftId);
      if (error) throw serviceError(error);
    },
    async createPage(draftId: string, name?: string): Promise<LevelDesignPage> {
      return parsePage(await rpc('create_level_design_page', { p_draft_id: draftId, p_name: name ?? null }));
    },
    async duplicatePage(pageId: string): Promise<LevelDesignPage> {
      return parsePage(await rpc('duplicate_level_design_page', { p_page_id: pageId }));
    },
    async renamePage(pageId: string, name: string): Promise<LevelDesignPage> {
      return parsePage(await rpc('rename_level_design_page', { p_page_id: pageId, p_name: name.trim() }));
    },
    async reorderPages(draftId: string, pageIds: string[]): Promise<LevelDesignPage[]> {
      const { data, error } = await supabase.rpc('reorder_level_design_pages', {
        p_draft_id: draftId, p_page_ids: pageIds,
      });
      if (error) throw serviceError(error);
      return (data ?? []).map(parsePage);
    },
    async deletePage(pageId: string): Promise<void> {
      const { error } = await supabase.rpc('delete_level_design_page', { p_page_id: pageId });
      if (error) throw serviceError(error);
    },
    async savePage(input: { pageId: string; expectedRevision: number; scene: LevelDesignSceneV1 }): Promise<LevelDesignPage> {
      const scene = LevelDesignSceneV1Schema.parse(input.scene);
      return parsePage(await rpc('save_level_design_page', {
        p_page_id: input.pageId,
        p_expected_revision: input.expectedRevision,
        p_scene: scene,
      }));
    },
  };
}

export type LevelDesignService = ReturnType<typeof createLevelDesignService>;
