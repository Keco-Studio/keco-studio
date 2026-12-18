'use client';

import { useMemo } from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@/lib/contexts/AuthContext';
import { useSidebarProjects } from '@/components/layout/hooks/useSidebarProjects';
import { StoryboardImportView } from '@/components/storyboard-system/StoryboardImportView';

export default function StoryboardProjectPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { userProfile } = useAuth();
  const { projects } = useSidebarProjects(userProfile?.id);
  const projectName = useMemo(
    () => projects.find((project) => project.id === projectId)?.name ?? 'Project',
    [projectId, projects],
  );
  return <StoryboardImportView projectId={projectId} projectName={projectName} />;
}
