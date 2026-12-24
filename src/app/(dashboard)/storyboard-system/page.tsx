'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function StoryboardLandingPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/script-system');
  }, [router]);

  return <div style={{ padding: 48, color: '#64748b' }} role="status">Redirecting to Keco Script…</div>;
}
