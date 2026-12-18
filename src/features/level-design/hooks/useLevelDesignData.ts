'use client';

import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSupabase } from '@/lib/SupabaseContext';
import { useAuth } from '@/lib/contexts/AuthContext';
import { isUuid } from '@/lib/utils/uuid';
import { createLevelDesignService } from '../services/levelDesignService';

export function useLevelDesignData(projectId: string, draftId: string) {
  const supabase = useSupabase();
  const { userProfile } = useAuth();
  const queryClient = useQueryClient();
  const service = useMemo(() => createLevelDesignService(supabase), [supabase]);
  const userId = userProfile?.id ?? '';
  const hasProjectId = isUuid(projectId);
  const hasDraftId = isUuid(draftId);
  const projectKey = ['level-design', 'project', projectId] as const;

  const projects = useQuery({
    queryKey: ['level-design', 'projects', userId],
    queryFn: () => service.listProjects(userId),
    enabled: Boolean(userId),
    staleTime: 120_000,
  });
  const role = useQuery({
    queryKey: ['level-design', 'role', projectId, userId],
    queryFn: () => service.getProjectRole(projectId, userId),
    enabled: Boolean(hasProjectId && userId),
  });
  const drafts = useQuery({
    queryKey: [...projectKey, 'drafts'],
    queryFn: () => service.listDrafts(projectId),
    enabled: hasProjectId,
  });
  const detail = useQuery({
    queryKey: [...projectKey, 'draft', draftId],
    queryFn: () => service.loadDraft(draftId),
    enabled: hasDraftId,
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: projectKey });
  const createDraft = useMutation({ mutationFn: ({ name }: { name: string }) => service.createDraft(projectId, name), onSuccess: invalidate });
  const renameDraft = useMutation({ mutationFn: ({ id, name }: { id: string; name: string }) => service.renameDraft(id, name), onSuccess: invalidate });
  const deleteDraft = useMutation({ mutationFn: service.deleteDraft, onSuccess: invalidate });
  const createPage = useMutation({ mutationFn: ({ name }: { name?: string }) => service.createPage(draftId, name), onSuccess: invalidate });
  const duplicatePage = useMutation({ mutationFn: service.duplicatePage, onSuccess: invalidate });
  const renamePage = useMutation({ mutationFn: ({ id, name }: { id: string; name: string }) => service.renamePage(id, name), onSuccess: invalidate });
  const deletePage = useMutation({ mutationFn: service.deletePage, onSuccess: invalidate });
  const reorderPages = useMutation({ mutationFn: (ids: string[]) => service.reorderPages(draftId, ids), onSuccess: invalidate });

  return {
    service,
    userId,
    projects,
    role,
    drafts,
    detail,
    readOnly: role.data === 'viewer',
    createDraft,
    renameDraft,
    deleteDraft,
    createPage,
    duplicatePage,
    renamePage,
    deletePage,
    reorderPages,
  };
}
