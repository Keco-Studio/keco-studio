'use client';

import { useCallback, useMemo } from 'react';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';

export type StoryboardDraft = {
  storyboardId: string;
  userId: string;
  baseRevision: number;
  content: StoryboardContent;
  savedAt: string;
};

export function storyboardDraftKey(userId: string, storyboardId: string) {
  return `keco.storyboard.draft.v1:${userId}:${storyboardId}`;
}

export function useStoryboardDraft(input: {
  userId: string;
  storyboardId: string;
  baseRevision: number;
}) {
  const key = useMemo(
    () => storyboardDraftKey(input.userId, input.storyboardId),
    [input.storyboardId, input.userId],
  );
  const read = useCallback((): StoryboardDraft | null => {
    try {
      return JSON.parse(window.localStorage.getItem(key) ?? 'null') as StoryboardDraft | null;
    } catch {
      return null;
    }
  }, [key]);
  const persist = useCallback((content: StoryboardContent) => {
    const draft: StoryboardDraft = {
      storyboardId: input.storyboardId,
      userId: input.userId,
      baseRevision: input.baseRevision,
      content,
      savedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(key, JSON.stringify(draft));
  }, [input.baseRevision, input.storyboardId, input.userId, key]);
  const clear = useCallback(() => window.localStorage.removeItem(key), [key]);
  return { key, read, persist, clear };
}
