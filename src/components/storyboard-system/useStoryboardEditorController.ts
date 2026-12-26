'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { saveBlob } from '@/lib/desktopRuntime';
import {
  parseStoryboardContent,
  type StoryboardContent,
} from '@/lib/storyboard-system/schema';
import type { StoryboardRow } from '@/lib/storyboard-system/storyboardService';
import { useStoryboardDraft, type StoryboardDraft } from './useStoryboardDraft';
import { useStoryboardHistory } from './useStoryboardHistory';

export type StoryboardImportPreview = {
  diff: { added: number; removed: number; invalidated: number };
  fingerprint: string;
  sourceChanged: boolean;
  scriptLibraryId: string;
};

export type StoryboardEditorController = {
  content: StoryboardContent;
  revision: number;
  message: string;
  busyKey: string;
  generationError: string;
  referenceUploadError: string;
  backdropUploadError: string;
  canUndo: boolean;
  canRedo: boolean;
  importPreview: StoryboardImportPreview | null;
  recoverableDraft: StoryboardDraft | null;
  previewOpen: boolean;
  previewShotId?: string;
  change(next: StoryboardContent): void;
  flushPendingSave(): Promise<void>;
  undo(): void;
  redo(): void;
  generate(body: Record<string, unknown>, key: string): Promise<void>;
  uploadCharacterReference(characterId: string, file: File): Promise<void>;
  uploadShotBackdrop(shotId: string, file: File): Promise<void>;
  previewImport(scriptLibraryId: string): Promise<void>;
  applyImport(): Promise<void>;
  cancelImport(): void;
  exportHtml(): Promise<void>;
  openPreview(shotId?: string): Promise<void>;
  closePreview(): void;
  restoreDraft(): void;
  discardDraft(): void;
  persistDraft(content?: StoryboardContent): void;
  setMessage(message: string): void;
};

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function mergeChangedRecord<T extends Record<string, unknown>>(
  base: T,
  server: T,
  local: T,
): T {
  const merged: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(base), ...Object.keys(server), ...Object.keys(local)])) {
    const baseValue = base[key];
    const serverValue = server[key];
    const localValue = local[key];
    merged[key] = sameValue(localValue, baseValue) ? serverValue : localValue;
  }
  return merged as T;
}

function entityId(entity: { id?: string }): string {
  if (!entity.id) throw new Error('Storyboard entity identity is required');
  return entity.id;
}

function mergeEntities<T extends { id?: string }>(
  base: readonly T[],
  server: readonly T[],
  local: readonly T[],
): T[] {
  const baseById = new Map(base.map((item) => [entityId(item), item]));
  const serverById = new Map(server.map((item) => [entityId(item), item]));
  const localById = new Map(local.map((item) => [entityId(item), item]));
  const localStructureChanged = !sameValue(
    base.map((item) => entityId(item)),
    local.map((item) => entityId(item)),
  );
  const mergeRetainedEntity = (baseItem: T, serverItem: T, localItem: T): T =>
    mergeChangedRecord(
      baseItem as T & Record<string, unknown>,
      serverItem as T & Record<string, unknown>,
      localItem as T & Record<string, unknown>,
    ) as T;

  if (!localStructureChanged) {
    const merged = server.flatMap((serverItem) => {
      const id = entityId(serverItem);
      const baseItem = baseById.get(id);
      const localItem = localById.get(id);
      if (!baseItem) return [serverItem];
      if (!localItem) return [];
      return [mergeRetainedEntity(baseItem, serverItem, localItem)];
    });
    for (const localItem of local) {
      const id = entityId(localItem);
      const baseItem = baseById.get(id);
      if (baseItem && !serverById.has(id) && !sameValue(localItem, baseItem)) {
        merged.push(localItem);
      }
    }
    return merged;
  }

  const merged = local.flatMap((localItem) => {
    const id = entityId(localItem);
    const baseItem = baseById.get(id);
    const serverItem = serverById.get(id);
    if (!baseItem) return [localItem];
    if (serverItem) return [mergeRetainedEntity(baseItem, serverItem, localItem)];
    return sameValue(localItem, baseItem) ? [] : [localItem];
  });
  const mergedIds = new Set(merged.map((item) => entityId(item)));
  const serverIds = server.map((item) => entityId(item));
  for (const [serverIndex, serverItem] of server.entries()) {
    const id = entityId(serverItem);
    if (baseById.has(id) || localById.has(id)) continue;
    let previousId: string | undefined;
    for (let index = serverIndex - 1; index >= 0; index -= 1) {
      if (mergedIds.has(serverIds[index])) {
        previousId = serverIds[index];
        break;
      }
    }
    let nextId: string | undefined;
    for (let index = serverIndex + 1; index < serverIds.length; index += 1) {
      if (mergedIds.has(serverIds[index])) {
        nextId = serverIds[index];
        break;
      }
    }
    const previousIndex = previousId
      ? merged.findIndex((item) => entityId(item) === previousId)
      : -1;
    const nextIndex = nextId
      ? merged.findIndex((item) => entityId(item) === nextId)
      : -1;
    const insertionIndex = previousIndex >= 0
      ? previousIndex + 1
      : nextIndex >= 0
        ? nextIndex
        : merged.length;
    merged.splice(insertionIndex, 0, serverItem);
    mergedIds.add(id);
  }
  return merged;
}

function rebaseServerContent(
  base: StoryboardContent,
  server: StoryboardContent,
  local: StoryboardContent,
): StoryboardContent {
  const merged = mergeChangedRecord(
    base as StoryboardContent & Record<string, unknown>,
    server as StoryboardContent & Record<string, unknown>,
    local as StoryboardContent & Record<string, unknown>,
  ) as StoryboardContent;
  merged.characters = mergeEntities(base.characters, server.characters, local.characters);
  merged.shots = mergeEntities(base.shots, server.shots, local.shots);
  const shotIds = new Set(merged.shots.map((shot) => shot.id));
  merged.shots = merged.shots.map((shot) => ({
    ...shot,
    branches: shot.branches.map((branch) => branch.targetShotId && !shotIds.has(branch.targetShotId)
      ? { ...branch, targetShotId: null }
      : branch),
  }));
  return parseStoryboardContent(merged);
}

export function useStoryboardEditorController(
  initialStoryboard: StoryboardRow,
  userId: string,
): StoryboardEditorController {
  const history = useStoryboardHistory(initialStoryboard.content);
  const historyRef = useRef(history);
  historyRef.current = history;
  const latestContentRef = useRef(history.value);
  latestContentRef.current = history.value;
  const [revision, setRevision] = useState(initialStoryboard.revision);
  const revisionRef = useRef(initialStoryboard.revision);
  const [busyKey, setBusyKey] = useState('');
  const busyKeyRef = useRef('');
  const [message, setMessageState] = useState('');
  const [generationError, setGenerationError] = useState('');
  const [referenceUploadError, setReferenceUploadError] = useState('');
  const [backdropUploadError, setBackdropUploadError] = useState('');
  const [previewShotId, setPreviewShotId] = useState<string | undefined>();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<StoryboardImportPreview | null>(null);
  const importPreviewRef = useRef<StoryboardImportPreview | null>(null);
  importPreviewRef.current = importPreview;
  const draft = useStoryboardDraft({
    userId,
    storyboardId: initialStoryboard.id,
    baseRevision: revision,
  });
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [recoverableDraft, setRecoverableDraft] = useState<StoryboardDraft | null>(() => {
    const saved = draft.read();
    return saved && JSON.stringify(saved.content) !== JSON.stringify(initialStoryboard.content)
      ? saved
      : null;
  });
  const lastPersistedContentRef = useRef(JSON.stringify(initialStoryboard.content));
  const autosaveTimerRef = useRef<number | null>(null);
  const mutationQueueRef = useRef<Promise<void>>(Promise.resolve());

  const setMessage = useCallback((nextMessage: string) => {
    setMessageState(nextMessage);
  }, []);

  const persistDraft = useCallback((content?: StoryboardContent) => {
    try {
      draftRef.current.persist(content ?? latestContentRef.current);
    } catch {
      setMessageState('Recovery storage is full. Server saves will continue.');
    }
  }, []);

  const enqueueMutation = useCallback(<T,>(operation: () => Promise<T>): Promise<T> => {
    const result = mutationQueueRef.current.then(operation, operation);
    mutationQueueRef.current = result.then(() => undefined, () => undefined);
    return result;
  }, []);

  const saveContent = useCallback(async (content: StoryboardContent): Promise<void> => {
    const serializedContent = JSON.stringify(content);
    if (lastPersistedContentRef.current === serializedContent) return;
    const expectedRevision = revisionRef.current;
    const response = await fetch(`/api/storyboards/${initialStoryboard.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ revision: expectedRevision, content }),
    });
    const result = await response.json();
    if (response.status === 409) {
      throw new Error('This Storyboard changed elsewhere. Reload before saving again; your recovery draft is preserved.');
    }
    if (!response.ok) throw new Error(result.error || 'Save failed');
    lastPersistedContentRef.current = serializedContent;
    revisionRef.current = result.storyboard.revision;
    setRevision(result.storyboard.revision);
  }, [initialStoryboard.id]);

  const clearAutosaveTimer = useCallback(() => {
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  }, []);

  const saveLatestUntilStable = useCallback(async (): Promise<void> => {
    while (lastPersistedContentRef.current !== JSON.stringify(latestContentRef.current)) {
      await saveContent(latestContentRef.current);
    }
  }, [saveContent]);

  const flushPendingSave = useCallback((): Promise<void> => {
    clearAutosaveTimer();
    return enqueueMutation(saveLatestUntilStable);
  }, [clearAutosaveTimer, enqueueMutation, saveLatestUntilStable]);

  useEffect(() => {
    const content = history.value;
    persistDraft(content);
    const serializedContent = JSON.stringify(content);
    if (lastPersistedContentRef.current === serializedContent) return;
    const timer = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      void enqueueMutation(async () => {
        try {
          await saveLatestUntilStable();
          setMessageState('Saved');
        } catch (error) {
          setMessageState(error instanceof Error && error.message.includes('changed elsewhere')
            ? error.message
            : 'Could not save. Your recovery draft is preserved in this browser.');
        }
      });
    }, 700);
    autosaveTimerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (autosaveTimerRef.current === timer) autosaveTimerRef.current = null;
    };
  }, [enqueueMutation, history.value, persistDraft, saveLatestUntilStable]);

  const change = useCallback((content: StoryboardContent) => {
    const nextContent = parseStoryboardContent(content);
    latestContentRef.current = nextContent;
    historyRef.current.change(nextContent);
  }, []);

  const undo = useCallback(() => historyRef.current.undo(), []);
  const redo = useCallback(() => historyRef.current.redo(), []);

  const generate = useCallback(async (body: Record<string, unknown>, key: string) => {
    if (busyKeyRef.current) return;
    busyKeyRef.current = key;
    setBusyKey(key);
    setGenerationError('');
    setReferenceUploadError('');
    setMessageState('Generating…');
    try {
      clearAutosaveTimer();
      await enqueueMutation(async () => {
        await saveLatestUntilStable();
        const baseContent = latestContentRef.current;
        const response = await fetch(`/api/storyboards/${initialStoryboard.id}/generate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...body, revision: revisionRef.current }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Generation failed');
        const serverContent = parseStoryboardContent(result.storyboard.content);
        const mergeServerMutation = (local: StoryboardContent) =>
          rebaseServerContent(baseContent, serverContent, local);
        const mergedContent = mergeServerMutation(latestContentRef.current);
        lastPersistedContentRef.current = JSON.stringify(serverContent);
        revisionRef.current = result.storyboard.revision;
        setRevision(result.storyboard.revision);
        latestContentRef.current = mergedContent;
        historyRef.current.rebase(mergeServerMutation);
        persistDraft(mergedContent);
        await saveLatestUntilStable();
        const warning = typeof result.warning === 'string' ? result.warning : '';
        setGenerationError(warning);
        setMessageState(warning || 'Generation saved.');
      });
    } catch (error) {
      const nextMessage = error instanceof Error
        ? error.message
        : 'Generation failed. The previous file was preserved.';
      setMessageState(nextMessage);
      if (body.action === 'character-reference') setGenerationError(nextMessage);
    } finally {
      busyKeyRef.current = '';
      setBusyKey('');
    }
  }, [clearAutosaveTimer, enqueueMutation, initialStoryboard.id, persistDraft, saveLatestUntilStable]);

  const uploadCharacterReference = useCallback(async (characterId: string, file: File) => {
    if (busyKeyRef.current) return;
    clearAutosaveTimer();
    const key = `reference-upload:${characterId}`;
    busyKeyRef.current = key;
    setBusyKey(key);
    setReferenceUploadError('');
    setGenerationError('');
    setMessageState('Uploading portrait…');
    try {
      await enqueueMutation(async () => {
        await saveLatestUntilStable();
        const form = new FormData();
        form.set('revision', String(revisionRef.current));
        form.set('file', file);
        const response = await fetch(
          `/api/storyboards/${initialStoryboard.id}/characters/${encodeURIComponent(characterId)}/reference`,
          { method: 'POST', body: form },
        );
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Portrait upload failed');
        const serverContent = parseStoryboardContent(result.storyboard.content);
        const reference = serverContent.characters.find(
          (character) => character.id === characterId,
        )?.reference;
        if (!reference) throw new Error('Portrait upload returned no character reference');
        const mergeReference = (content: StoryboardContent): StoryboardContent =>
          parseStoryboardContent({
            ...content,
            characters: content.characters.map((character) => character.id === characterId
              ? { ...character, reference }
              : character),
          });
        const mergedContent = mergeReference(latestContentRef.current);
        lastPersistedContentRef.current = JSON.stringify(serverContent);
        revisionRef.current = result.storyboard.revision;
        setRevision(result.storyboard.revision);
        latestContentRef.current = mergedContent;
        historyRef.current.rebase(mergeReference);
        persistDraft(mergedContent);
        const warning = typeof result.warning === 'string' ? result.warning : '';
        setReferenceUploadError(warning);
        setMessageState(warning || 'Portrait uploaded.');
      });
    } catch (error) {
      const nextMessage = error instanceof Error
        ? error.message
        : 'Portrait upload failed. The previous portrait was preserved.';
      setReferenceUploadError(nextMessage);
      setMessageState(nextMessage);
    } finally {
      busyKeyRef.current = '';
      setBusyKey('');
    }
  }, [clearAutosaveTimer, enqueueMutation, initialStoryboard.id, persistDraft, saveLatestUntilStable]);

  const uploadShotBackdrop = useCallback(async (shotId: string, file: File) => {
    if (busyKeyRef.current) return;
    clearAutosaveTimer();
    const key = `backdrop-upload:${shotId}`;
    busyKeyRef.current = key;
    setBusyKey(key);
    setBackdropUploadError('');
    setMessageState('Uploading backdrop…');
    try {
      await enqueueMutation(async () => {
        await saveLatestUntilStable();
        const baseContent = latestContentRef.current;
        const form = new FormData();
        form.set('revision', String(revisionRef.current));
        form.set('file', file);
        const response = await fetch(
          `/api/storyboards/${initialStoryboard.id}/shots/${encodeURIComponent(shotId)}/backdrop`,
          { method: 'POST', body: form },
        );
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Backdrop upload failed');
        const serverContent = parseStoryboardContent(result.storyboard.content);
        const mergeServerMutation = (local: StoryboardContent) =>
          rebaseServerContent(baseContent, serverContent, local);
        const mergedContent = mergeServerMutation(latestContentRef.current);
        lastPersistedContentRef.current = JSON.stringify(serverContent);
        revisionRef.current = result.storyboard.revision;
        setRevision(result.storyboard.revision);
        latestContentRef.current = mergedContent;
        historyRef.current.rebase(mergeServerMutation);
        persistDraft(mergedContent);
        await saveLatestUntilStable();
        const warning = typeof result.warning === 'string' ? result.warning : '';
        setBackdropUploadError(warning);
        setMessageState(warning || 'Backdrop uploaded.');
      });
    } catch (error) {
      const nextMessage = error instanceof Error
        ? error.message
        : 'Backdrop upload failed. Previous media was preserved.';
      setBackdropUploadError(nextMessage);
      setMessageState(nextMessage);
    } finally {
      busyKeyRef.current = '';
      setBusyKey('');
    }
  }, [clearAutosaveTimer, enqueueMutation, initialStoryboard.id, persistDraft, saveLatestUntilStable]);

  const previewImport = useCallback(async (scriptLibraryId: string) => {
    busyKeyRef.current = 'import';
    setBusyKey('import');
    try {
      const response = await fetch(`/api/storyboards/${initialStoryboard.id}/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'preview', scriptLibraryId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Update preview failed');
      const nextPreview = { ...result.preview, scriptLibraryId } as StoryboardImportPreview;
      importPreviewRef.current = nextPreview;
      setImportPreview(nextPreview);
    } catch (error) {
      setMessageState(error instanceof Error ? error.message : 'Update preview failed');
    } finally {
      busyKeyRef.current = '';
      setBusyKey('');
    }
  }, [initialStoryboard.id]);

  const applyImport = useCallback(async () => {
    const preview = importPreviewRef.current;
    if (!preview) return;
    busyKeyRef.current = 'import';
    setBusyKey('import');
    try {
      clearAutosaveTimer();
      await enqueueMutation(async () => {
        await saveLatestUntilStable();
        const baseContent = latestContentRef.current;
        const response = await fetch(`/api/storyboards/${initialStoryboard.id}/import`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            mode: 'apply',
            scriptLibraryId: preview.scriptLibraryId,
            expectedRevision: revisionRef.current,
            expectedFingerprint: preview.fingerprint,
          }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Update failed');
        const serverContent = parseStoryboardContent(result.storyboard.content);
        const mergeServerMutation = (local: StoryboardContent) =>
          rebaseServerContent(baseContent, serverContent, local);
        const mergedContent = mergeServerMutation(latestContentRef.current);
        lastPersistedContentRef.current = JSON.stringify(serverContent);
        revisionRef.current = result.storyboard.revision;
        setRevision(result.storyboard.revision);
        latestContentRef.current = mergedContent;
        historyRef.current.rebase(mergeServerMutation);
        importPreviewRef.current = null;
        setImportPreview(null);
        persistDraft(mergedContent);
        await saveLatestUntilStable();
        setMessageState('Storyboard updated from the saved Script.');
      });
    } catch (error) {
      setMessageState(error instanceof Error
        ? error.message
        : 'Update failed. The previous file was preserved.');
    } finally {
      busyKeyRef.current = '';
      setBusyKey('');
    }
  }, [clearAutosaveTimer, enqueueMutation, initialStoryboard.id, persistDraft, saveLatestUntilStable]);

  const cancelImport = useCallback(() => {
    importPreviewRef.current = null;
    setImportPreview(null);
  }, []);

  const exportHtml = useCallback(async () => {
    busyKeyRef.current = 'export';
    setBusyKey('export');
    try {
      clearAutosaveTimer();
      await enqueueMutation(async () => {
        let blob: Blob;
        do {
          await saveLatestUntilStable();
          const response = await fetch(`/api/storyboards/${initialStoryboard.id}/export`);
          if (!response.ok) throw new Error('Export failed');
          blob = await response.blob();
        } while (lastPersistedContentRef.current !== JSON.stringify(latestContentRef.current));
        await saveBlob(blob, `${latestContentRef.current.name}.html`, blob.type);
      });
    } catch {
      setMessageState('Export failed. The Storyboard was not changed.');
    } finally {
      busyKeyRef.current = '';
      setBusyKey('');
    }
  }, [clearAutosaveTimer, enqueueMutation, initialStoryboard.id, saveLatestUntilStable]);

  const openPreview = useCallback(async (shotId?: string) => {
    await flushPendingSave();
    setPreviewShotId(shotId);
    setPreviewOpen(true);
  }, [flushPendingSave]);
  const closePreview = useCallback(() => setPreviewOpen(false), []);

  const restoreDraft = useCallback(() => {
    setRecoverableDraft((current) => {
      if (current) {
        const content = parseStoryboardContent(current.content);
        latestContentRef.current = content;
        historyRef.current.replace(content);
      }
      return null;
    });
  }, []);

  const discardDraft = useCallback(() => {
    draftRef.current.clear();
    setRecoverableDraft(null);
  }, []);

  return {
    content: history.value,
    revision,
    message,
    busyKey,
    generationError,
    referenceUploadError,
    backdropUploadError,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    importPreview,
    recoverableDraft,
    previewOpen,
    previewShotId,
    change,
    flushPendingSave,
    undo,
    redo,
    generate,
    uploadCharacterReference,
    uploadShotBackdrop,
    previewImport,
    applyImport,
    cancelImport,
    exportHtml,
    openPreview,
    closePreview,
    restoreDraft,
    discardDraft,
    persistDraft,
    setMessage,
  };
}
