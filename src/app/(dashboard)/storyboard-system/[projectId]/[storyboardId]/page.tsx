'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { StoryboardRow } from '@/lib/storyboard-system/storyboardService';
import { legacyStoryboardDestination } from '@/lib/storyboard-system/legacyStoryboardDestination';

type SourceLibrary = {
  project_id: string;
  source_document_id: string | null;
  document_export_type: string;
};

const verificationError = 'Unable to verify this Storyboard right now.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

function isDefinitivelyUnavailable(response: Response) {
  return response.status === 403 || response.status === 404;
}

function asSourceLibrary(value: unknown): SourceLibrary | null {
  if (!isRecord(value)) return null;
  const projectId = value.project_id;
  const exportType = value.document_export_type;
  const sourceDocumentId = value.source_document_id;
  if (
    typeof projectId !== 'string' ||
    typeof exportType !== 'string' ||
    !Object.hasOwn(value, 'source_document_id')
  ) {
    return null;
  }
  let parsedSourceDocumentId: string | null;
  if (sourceDocumentId === null) {
    parsedSourceDocumentId = null;
  } else if (typeof sourceDocumentId === 'string') {
    parsedSourceDocumentId = sourceDocumentId;
  } else {
    return null;
  }
  return {
    project_id: projectId,
    document_export_type: exportType,
    source_document_id: parsedSourceDocumentId,
  };
}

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
      let board: StoryboardRow;
      try {
        const boardResponse = await fetch(`/api/storyboards/${storyboardId}`);
        if (!boardResponse.ok) throw new Error('Could not load Storyboard');
        const boardResult = await boardResponse.json() as { storyboard?: StoryboardRow };
        if (!boardResult.storyboard) throw new Error('Could not load Storyboard');
        board = boardResult.storyboard;
      } catch {
        if (!cancelled) setError('Could not load Storyboard');
        return;
      }

      if (cancelled) return;
      setStoryboard(board);

      const destination = legacyStoryboardDestination(board);
      const sourceLibraryId = board.source_script_library_id;
      if (!destination || !sourceLibraryId || board.project_id !== projectId) {
        if (!cancelled) setSourceUnavailable(true);
        return;
      }

      let libraryResponse: Response;
      try {
        libraryResponse = await fetch(`/api/libraries/${sourceLibraryId}`);
      } catch {
        if (!cancelled) setError(verificationError);
        return;
      }
      if (!libraryResponse.ok) {
        if (!cancelled) {
          if (isDefinitivelyUnavailable(libraryResponse)) setSourceUnavailable(true);
          else setError(verificationError);
        }
        return;
      }

      let library: SourceLibrary | null;
      try {
        library = asSourceLibrary(await libraryResponse.json());
      } catch {
        library = null;
      }
      if (!library) {
        if (!cancelled) setError(verificationError);
        return;
      }
      if (
        library.project_id !== board.project_id ||
        library.document_export_type !== 'script' ||
        !library.source_document_id
      ) {
        if (!cancelled) setSourceUnavailable(true);
        return;
      }

      let membershipResponse: Response;
      try {
        membershipResponse = await fetch(
          `/api/script-workspace/${board.project_id}/${library.source_document_id}`,
        );
      } catch {
        if (!cancelled) setError(verificationError);
        return;
      }
      if (!membershipResponse.ok) {
        if (!cancelled) {
          if (isDefinitivelyUnavailable(membershipResponse)) setSourceUnavailable(true);
          else setError(verificationError);
        }
        return;
      }

      let membership: unknown;
      try {
        membership = await membershipResponse.json();
      } catch {
        if (!cancelled) setError(verificationError);
        return;
      }
      if (!isRecord(membership) || typeof membership.member !== 'boolean') {
        if (!cancelled) setError(verificationError);
        return;
      }
      if (!membership.member) {
        if (!cancelled) setSourceUnavailable(true);
        return;
      }

      if (!cancelled) router.replace(destination);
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
