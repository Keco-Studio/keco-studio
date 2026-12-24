'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';

export default function StoryboardProjectPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();

  useEffect(() => {
    router.replace(`/script-system/${projectId}`);
  }, [projectId, router]);

  return <div style={{ padding: 48, color: '#64748b' }} role="status">Redirecting to Keco Script…</div>;
}
