'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@/lib/contexts/AuthContext';
import { StoryboardEditor } from '@/components/storyboard-system/StoryboardEditor';
import type { StoryboardRow } from '@/lib/storyboard-system/storyboardService';

export default function StoryboardFilePage() {
  const { storyboardId } = useParams<{ storyboardId: string }>();
  const { userProfile } = useAuth();
  const [storyboard, setStoryboard] = useState<StoryboardRow | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError('');
    setStoryboard(null);
    void fetch(`/api/storyboards/${storyboardId}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load Storyboard');
        if (!cancelled) setStoryboard(result.storyboard);
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Could not load Storyboard');
      });
    return () => { cancelled = true; };
  }, [retry, storyboardId]);

  if (error) {
    return <div style={{ padding: 48 }}><p role="alert">{error}</p><button type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button></div>;
  }
  if (!storyboard || !userProfile?.id) {
    return <div style={{ padding: 48, color: '#64748b' }}>Loading Storyboard…</div>;
  }
  return <StoryboardEditor initialStoryboard={storyboard} userId={userProfile.id} />;
}
