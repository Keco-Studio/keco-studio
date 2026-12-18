'use client';

import { useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/contexts/AuthContext';
import { useSidebarProjects } from '@/components/layout/hooks/useSidebarProjects';
import {
  readStoryboardProjectPreference,
  writeStoryboardProjectPreference,
} from '@/lib/storyboard-system/projectPreference';

export default function StoryboardLandingPage() {
  const router = useRouter();
  const { userProfile } = useAuth();
  const { projects, isLoading, error, refetch } = useSidebarProjects(userProfile?.id);
  const targetProject = useMemo(() => {
    const preferred = readStoryboardProjectPreference();
    return projects.find((project) => project.id === preferred?.projectId) ?? projects[0] ?? null;
  }, [projects]);

  useEffect(() => {
    if (isLoading || !targetProject) return;
    writeStoryboardProjectPreference({
      projectId: targetProject.id,
      projectName: targetProject.name,
    });
    router.replace(`/storyboard-system/${targetProject.id}`);
  }, [isLoading, router, targetProject]);

  if (error) {
    return <div style={{ padding: 48 }}><p role="alert">{error.message}</p><button type="button" onClick={() => void refetch()}>Retry</button></div>;
  }
  if (!isLoading && projects.length === 0) {
    return <div style={{ padding: 48 }}><h1>No Studio projects</h1><p>Create or join a project before using Storyboard.</p><Link href="/projects">Go to projects</Link></div>;
  }
  return <div style={{ padding: 48, color: '#64748b' }}>Loading Storyboard…</div>;
}
