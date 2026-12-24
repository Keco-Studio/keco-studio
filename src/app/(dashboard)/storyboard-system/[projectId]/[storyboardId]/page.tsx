'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { StoryboardRow } from '@/lib/storyboard-system/storyboardService';
import { legacyStoryboardDestination } from '@/lib/storyboard-system/legacyStoryboardDestination';

type SourceLibrary = {
  project_id?: string;
  source_document_id?: string | null;
  document_export_type?: string | null;
};

export default function StoryboardFilePage() {
  const { projectId, storyboardId } = useParams<{ projectId: string; storyboardId: string }>();
  const router = useRouter();
  const [storyboard, setStoryboard] = useState<StoryboardRow | null>(null);
  const [error, setError] = useState('');
  const [sourceUnavailable, setSourceUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError('');
    setStoryboard(null);
    setSourceUnavailable(false);

    void (async () => {
      try {
        const boardResponse = await fetch(`/api/storyboards/${storyboardId}`);
        if (!boardResponse.ok) throw new Error('Could not load Storyboard');
        const boardResult = await boardResponse.json() as { storyboard?: StoryboardRow };
        const board = boardResult.storyboard;
        if (!board) throw new Error('Could not load Storyboard');
        if (cancelled) return;
        setStoryboard(board);

        const destination = legacyStoryboardDestination(board);
        if (!destination || board.project_id !== projectId) {
          if (!cancelled) setSourceUnavailable(true);
          return;
        }

        const libraryResponse = await fetch(`/api/libraries/${board.source_script_library_id}`).catch(() => null);
        if (!libraryResponse?.ok) {
          if (!cancelled) setSourceUnavailable(true);
          return;
        }
        const library = await libraryResponse.json().catch(() => null) as SourceLibrary | null;
        if (
          library?.project_id !== board.project_id ||
          library?.document_export_type !== 'script' ||
          !library?.source_document_id
        ) {
          if (!cancelled) setSourceUnavailable(true);
          return;
        }

        const membershipResponse = await fetch(
          `/api/script-workspace/${board.project_id}/${library.source_document_id}`,
        ).catch(() => null);
        if (!membershipResponse?.ok) {
          if (!cancelled) setSourceUnavailable(true);
          return;
        }
        const membership = await membershipResponse.json().catch(() => null) as { member?: boolean } | null;
        if (!membership.member) {
          if (!cancelled) setSourceUnavailable(true);
          return;
        }

        if (!cancelled) router.replace(destination);
      } catch {
        if (!cancelled) setError('Could not load Storyboard');
      }
    })();

    return () => { cancelled = true; };
  }, [projectId, retry, router, storyboardId]);

  if (error) {
    return <div style={{ padding: 48 }}><p role="alert">{error}</p><button type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button></div>;
  }
  if (!storyboard) {
    return <div style={{ padding: 48, color: '#64748b' }}>Loading Storyboard…</div>;
  }
  if (sourceUnavailable) {
    return (
      <div style={{ padding: 48 }}>
        <h1>Storyboard needs its source Script</h1>
        <p><strong>{storyboard.name}</strong> can no longer be opened from this link.</p>
        <p>The linked Script is unavailable in this project’s Script workspace.</p>
        <Link href={`/script-system/${storyboard.project_id}`}>Open Script workspace</Link>
      </div>
    );
  }
  return <div style={{ padding: 48, color: '#64748b' }}>Opening Script Storyboard…</div>;
}
