'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { LevelDesignSceneV1 } from '../model/scene';
import { clearLevelDesignRecovery, writeLevelDesignRecovery } from '../model/recovery';

export type LevelDesignSaveStatus = 'saved' | 'dirty' | 'saving' | 'failed' | 'conflict';

type Input = {
  pageId: string;
  revision: number;
  initialScene: LevelDesignSceneV1;
  recoveryKey: string;
  enabled: boolean;
  savePage: (input: {
    pageId: string;
    expectedRevision: number;
    scene: LevelDesignSceneV1;
  }) => Promise<{ revision: number }>;
};

export function useLevelDesignAutosave(input: Input) {
  const [status, setStatus] = useState<LevelDesignSaveStatus>('saved');
  const sceneRef = useRef(input.initialScene);
  const revisionRef = useRef(input.revision);
  const dirtyRef = useRef(false);
  const savingRef = useRef<Promise<boolean> | null>(null);
  const conflictRef = useRef(false);

  useEffect(() => {
    sceneRef.current = input.initialScene;
    revisionRef.current = input.revision;
    dirtyRef.current = false;
    conflictRef.current = false;
    setStatus('saved');
  }, [input.pageId, input.initialScene, input.revision]);

  const flush = useCallback(async (): Promise<boolean> => {
    if (!input.enabled || !dirtyRef.current || conflictRef.current) return !conflictRef.current;
    if (savingRef.current) return savingRef.current;
    setStatus('saving');
    const pending = input.savePage({
      pageId: input.pageId,
      expectedRevision: revisionRef.current,
      scene: sceneRef.current,
    }).then((saved) => {
      revisionRef.current = saved.revision;
      dirtyRef.current = false;
      clearLevelDesignRecovery(input.recoveryKey);
      setStatus('saved');
      return true;
    }).catch((cause: unknown) => {
      if ((cause as { code?: string } | null)?.code === 'CONFLICT') {
        conflictRef.current = true;
        setStatus('conflict');
      } else {
        setStatus('failed');
      }
      return false;
    }).finally(() => {
      savingRef.current = null;
    });
    savingRef.current = pending;
    return pending;
  }, [input.enabled, input.pageId, input.recoveryKey, input.savePage]);

  const update = useCallback((scene: LevelDesignSceneV1) => {
    if (!input.enabled || conflictRef.current) return;
    sceneRef.current = scene;
    dirtyRef.current = true;
    writeLevelDesignRecovery(input.recoveryKey, {
      scene,
      revision: revisionRef.current,
      savedAt: new Date().toISOString(),
    });
    setStatus('dirty');
  }, [input.enabled, input.recoveryKey]);

  const discard = useCallback(() => {
    dirtyRef.current = false;
    conflictRef.current = false;
    sceneRef.current = input.initialScene;
    clearLevelDesignRecovery(input.recoveryKey);
    setStatus('saved');
  }, [input.initialScene, input.recoveryKey]);

  useEffect(() => {
    if (status !== 'dirty' || !input.enabled || conflictRef.current) return;
    const timer = window.setTimeout(() => { void flush(); }, 2_000);
    return () => window.clearTimeout(timer);
  }, [flush, input.enabled, status]);

  return { status, update, flush, discard, conflict: status === 'conflict' };
}
