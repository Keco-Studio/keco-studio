'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { StoryboardRow } from '@/lib/storyboard-system/storyboardService';

export type ScriptStoryboardInput = {
  projectId?: string;
  libraryId: string;
  libraryName: string;
  enabled: boolean;
};

export type ScriptStoryboardState = {
  storyboard: StoryboardRow | null;
  loading: boolean;
  creating: boolean;
  error: string | null;
  retry(): void;
  refresh(): void;
};

type StoryboardListPayload = {
  storyboards?: StoryboardRow[];
  error?: string;
};

type StoryboardPayload = {
  storyboard?: StoryboardRow;
  error?: string;
};

const inFlightCreations = new Map<string, Promise<StoryboardRow>>();

async function json<T>(response: Response): Promise<T> {
  return response.json().catch(() => ({})) as Promise<T>;
}

function responseError(payload: { error?: string }, fallback: string): Error {
  return new Error(payload.error ?? fallback);
}

function newestLinkedStoryboard(
  storyboards: StoryboardRow[],
  libraryId: string,
): StoryboardRow | null {
  return storyboards
    .filter((storyboard) => storyboard.source_script_library_id === libraryId)
    .sort((left, right) => Date.parse(right.updated_at) - Date.parse(left.updated_at))[0] ?? null;
}

function createLinkedStoryboard(input: {
  projectId: string;
  libraryId: string;
  libraryName: string;
}): Promise<StoryboardRow> {
  const key = `${input.projectId}:${input.libraryId}`;
  const existing = inFlightCreations.get(key);
  if (existing) return existing;

  let tracked: Promise<StoryboardRow>;
  const request = fetch('/api/storyboards', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectId: input.projectId,
      folderId: null,
      name: `${input.libraryName.trim() || 'Untitled Script'} board`,
      scriptLibraryId: input.libraryId,
    }),
  }).then(async (response) => {
    const payload = await json<StoryboardPayload>(response);
    if (!response.ok || !payload.storyboard) {
      throw responseError(payload, 'Unable to create the Storyboard.');
    }
    return payload.storyboard;
  });
  tracked = request.finally(() => {
    if (inFlightCreations.get(key) === tracked) inFlightCreations.delete(key);
  });
  inFlightCreations.set(key, tracked);
  return tracked;
}

export function useScriptStoryboard({
  projectId,
  libraryId,
  libraryName,
  enabled,
}: ScriptStoryboardInput): ScriptStoryboardState {
  const [storyboard, setStoryboard] = useState<StoryboardRow | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestVersion, setRequestVersion] = useState(0);
  const identityRef = useRef<string | null>(null);
  const errorRef = useRef<string | null>(null);
  errorRef.current = error;

  const retry = useCallback(() => {
    setError(null);
    setRequestVersion((value) => value + 1);
  }, []);
  const refresh = useCallback(() => {
    setError(null);
    setRequestVersion((value) => value + 1);
  }, []);

  useEffect(() => {
    const identity = projectId ? `${projectId}:${libraryId}` : null;
    const identityChanged = identityRef.current !== identity;
    if (!enabled || !projectId) {
      if (identityChanged) {
        identityRef.current = identity;
        setError(null);
      }
      setStoryboard(null);
      setLoading(false);
      setCreating(false);
      return;
    }

    let active = true;
    if (identityChanged) {
      identityRef.current = identity;
      setStoryboard(null);
      setError(null);
    } else if (errorRef.current) {
      setLoading(false);
      setCreating(false);
      return;
    }
    setLoading(true);
    setCreating(false);

    void (async () => {
      try {
        const response = await fetch(
          `/api/storyboards?projectId=${encodeURIComponent(projectId)}`,
        );
        const payload = await json<StoryboardListPayload>(response);
        if (!response.ok || !Array.isArray(payload.storyboards)) {
          throw responseError(payload, 'Unable to load Storyboards.');
        }
        const existing = newestLinkedStoryboard(payload.storyboards, libraryId);
        if (existing) {
          if (active) {
            setStoryboard(existing);
            setError(null);
          }
          return;
        }

        if (active) setCreating(true);
        const created = await createLinkedStoryboard({ projectId, libraryId, libraryName });
        if (active) {
          setStoryboard(created);
          setError(null);
        }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Unable to resolve the Storyboard.');
        }
      } finally {
        if (active) {
          setLoading(false);
          setCreating(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [enabled, libraryId, libraryName, projectId, requestVersion]);

  return { storyboard, loading, creating, error, retry, refresh };
}
