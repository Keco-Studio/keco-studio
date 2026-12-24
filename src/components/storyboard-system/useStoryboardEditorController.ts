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
  canUndo: boolean;
  canRedo: boolean;
  importPreview: StoryboardImportPreview | null;
  recoverableDraft: StoryboardDraft | null;
  previewOpen: boolean;
  previewShotId?: string;
  change(next: StoryboardContent): void;
  undo(): void;
  redo(): void;
  generate(body: Record<string, unknown>, key: string): Promise<void>;
  uploadCharacterReference(characterId: string, file: File): Promise<void>;
  previewImport(scriptLibraryId: string): Promise<void>;
  applyImport(): Promise<void>;
  cancelImport(): void;
  exportHtml(): Promise<void>;
  openPreview(shotId?: string): void;
  closePreview(): void;
  restoreDraft(): void;
  discardDraft(): void;
  persistDraft(content?: StoryboardContent): void;
  setMessage(message: string): void;
};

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

  useEffect(() => {
    const content = history.value;
    persistDraft(content);
    const serializedContent = JSON.stringify(content);
    if (lastPersistedContentRef.current === serializedContent) return;
    const timer = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      void enqueueMutation(async () => {
        try {
          await saveContent(latestContentRef.current);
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
  }, [enqueueMutation, history.value, persistDraft, saveContent]);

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
      const response = await fetch(`/api/storyboards/${initialStoryboard.id}/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...body, revision: revisionRef.current }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Generation failed');
      const content = parseStoryboardContent(result.storyboard.content);
      lastPersistedContentRef.current = JSON.stringify(content);
      revisionRef.current = result.storyboard.revision;
      setRevision(result.storyboard.revision);
      latestContentRef.current = content;
      historyRef.current.replace(content);
      persistDraft(content);
      setMessageState('Generation saved.');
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
  }, [initialStoryboard.id, persistDraft]);

  const uploadCharacterReference = useCallback(async (characterId: string, file: File) => {
    if (busyKeyRef.current) return;
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    const key = `reference-upload:${characterId}`;
    busyKeyRef.current = key;
    setBusyKey(key);
    setReferenceUploadError('');
    setGenerationError('');
    setMessageState('Uploading portrait…');
    try {
      await enqueueMutation(async () => {
        await saveContent(latestContentRef.current);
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
  }, [enqueueMutation, initialStoryboard.id, persistDraft, saveContent]);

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
      const content = parseStoryboardContent(result.storyboard.content);
      lastPersistedContentRef.current = JSON.stringify(content);
      revisionRef.current = result.storyboard.revision;
      setRevision(result.storyboard.revision);
      latestContentRef.current = content;
      historyRef.current.replace(content);
      importPreviewRef.current = null;
      setImportPreview(null);
      persistDraft(content);
      setMessageState('Storyboard updated from the saved Script.');
    } catch (error) {
      setMessageState(error instanceof Error
        ? error.message
        : 'Update failed. The previous file was preserved.');
    } finally {
      busyKeyRef.current = '';
      setBusyKey('');
    }
  }, [initialStoryboard.id, persistDraft]);

  const cancelImport = useCallback(() => {
    importPreviewRef.current = null;
    setImportPreview(null);
  }, []);

  const exportHtml = useCallback(async () => {
    busyKeyRef.current = 'export';
    setBusyKey('export');
    try {
      const response = await fetch(`/api/storyboards/${initialStoryboard.id}/export`);
      if (!response.ok) throw new Error('Export failed');
      const blob = await response.blob();
      await saveBlob(blob, `${historyRef.current.value.name}.html`, blob.type);
    } catch {
      setMessageState('Export failed. The Storyboard was not changed.');
    } finally {
      busyKeyRef.current = '';
      setBusyKey('');
    }
  }, [initialStoryboard.id]);

  const openPreview = useCallback((shotId?: string) => {
    setPreviewShotId(shotId);
    setPreviewOpen(true);
  }, []);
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
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    importPreview,
    recoverableDraft,
    previewOpen,
    previewShotId,
    change,
    undo,
    redo,
    generate,
    uploadCharacterReference,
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
