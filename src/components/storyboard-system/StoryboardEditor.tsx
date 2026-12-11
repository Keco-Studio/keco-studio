'use client';

import { useEffect, useRef, useState } from 'react';
import { DialogueTab } from './DialogueTab';
import { CharactersTab } from './CharactersTab';
import { ShotScriptTab } from './ShotScriptTab';
import { PreviewOverlay } from './PreviewOverlay';
import { ScriptSourcePicker } from './ScriptSourcePicker';
import { TemplateControls } from './TemplateControls';
import { useStoryboardDraft } from './useStoryboardDraft';
import { useStoryboardHistory } from './useStoryboardHistory';
import {
  parseStoryboardContent,
  type StoryboardContent,
} from '@/lib/storyboard-system/schema';
import type { StoryboardRow } from '@/lib/storyboard-system/storyboardService';
import styles from './StoryboardEditor.module.css';

type Tab = 'dialogue' | 'characters' | 'shots';

export function StoryboardEditor({ initialStoryboard, userId }: {
  initialStoryboard: StoryboardRow;
  userId: string;
}) {
  const history = useStoryboardHistory(initialStoryboard.content);
  const [revision, setRevision] = useState(initialStoryboard.revision);
  const revisionRef = useRef(initialStoryboard.revision);
  const [tab, setTab] = useState<Tab>('dialogue');
  const [busyKey, setBusyKey] = useState('');
  const [message, setMessage] = useState('');
  const [previewShotId, setPreviewShotId] = useState<string | undefined>();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<null | {
    diff: { added: number; removed: number; invalidated: number };
    fingerprint: string;
    sourceChanged: boolean;
    scriptLibraryId: string;
  }>(null);
  const draft = useStoryboardDraft({
    userId,
    storyboardId: initialStoryboard.id,
    baseRevision: revision,
  });
  const [recoverableDraft, setRecoverableDraft] = useState(() => {
    const saved = draft.read();
    return saved && JSON.stringify(saved.content) !== JSON.stringify(initialStoryboard.content)
      ? saved
      : null;
  });
  const lastPersistedContentRef = useRef(JSON.stringify(initialStoryboard.content));

  const persistDraft = (content = history.value) => {
    try {
      draft.persist(content);
    } catch {
      setMessage('Recovery storage is full. Server saves will continue.');
    }
  };

  useEffect(() => {
    persistDraft(history.value);
    const serializedContent = JSON.stringify(history.value);
    if (lastPersistedContentRef.current === serializedContent) return;
    const timer = window.setTimeout(async () => {
      try {
        const expectedRevision = revisionRef.current;
        const response = await fetch(`/api/storyboards/${initialStoryboard.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ revision: expectedRevision, content: history.value }),
        });
        const result = await response.json();
        if (response.status === 409) {
          setMessage('This Storyboard changed elsewhere. Reload before saving again; your recovery draft is preserved.');
          return;
        }
        if (!response.ok) throw new Error(result.error || 'Save failed');
        lastPersistedContentRef.current = serializedContent;
        revisionRef.current = result.storyboard.revision;
        setRevision(result.storyboard.revision);
        setMessage('Saved');
      } catch {
        setMessage('Could not save. Your recovery draft is preserved in this browser.');
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [history.value]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (content: StoryboardContent) => {
    history.change(parseStoryboardContent(content));
  };

  const switchTab = (next: Tab) => {
    persistDraft();
    setTab(next);
  };

  const generate = async (body: Record<string, unknown>, key: string) => {
    if (busyKey) return;
    setBusyKey(key);
    setMessage('Generating…');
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
      history.replace(content);
      persistDraft(content);
      setMessage('Generation saved.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Generation failed. The previous file was preserved.');
    } finally {
      setBusyKey('');
    }
  };

  const previewImport = async (scriptLibraryId: string) => {
    setBusyKey('import');
    try {
      const response = await fetch(`/api/storyboards/${initialStoryboard.id}/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'preview', scriptLibraryId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Update preview failed');
      setImportPreview({ ...result.preview, scriptLibraryId });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Update preview failed');
    } finally {
      setBusyKey('');
    }
  };

  const applyImport = async () => {
    if (!importPreview) return;
    setBusyKey('import');
    try {
      const response = await fetch(`/api/storyboards/${initialStoryboard.id}/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'apply',
          scriptLibraryId: importPreview.scriptLibraryId,
          expectedRevision: revisionRef.current,
          expectedFingerprint: importPreview.fingerprint,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Update failed');
      const content = parseStoryboardContent(result.storyboard.content);
      lastPersistedContentRef.current = JSON.stringify(content);
      revisionRef.current = result.storyboard.revision;
      setRevision(result.storyboard.revision);
      history.replace(content);
      setImportPreview(null);
      setMessage('Storyboard updated from the saved Script.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Update failed. The previous file was preserved.');
    } finally {
      setBusyKey('');
    }
  };

  const exportHtml = async () => {
    setBusyKey('export');
    try {
      const response = await fetch(`/api/storyboards/${initialStoryboard.id}/export`);
      if (!response.ok) throw new Error('Export failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${history.value.name}.html`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setMessage('Export failed. The Storyboard was not changed.');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <main className={styles.editor}>
      <header className={styles.editorHeader}>
        <div className={styles.identity}>
          <span className={styles.filmMark} aria-hidden><i /><i /><i /></span>
          <div><span>Storyboard file · revision {revision}</span><h1>{history.value.name}</h1></div>
        </div>
        <div className={styles.headerActions}>
          <ScriptSourcePicker
            projectId={initialStoryboard.project_id}
            currentSourceId={history.value.source?.libraryId ?? null}
            busy={busyKey === 'import'}
            onPreview={(scriptLibraryId) => void previewImport(scriptLibraryId)}
          />
          <button type="button" aria-label="Full preview" onClick={() => { setPreviewShotId(undefined); setPreviewOpen(true); }} disabled={!history.value.shots.length}>Full preview</button>
          <button type="button" onClick={() => void exportHtml()} disabled={busyKey === 'export'}>{busyKey === 'export' ? 'Exporting…' : 'Export HTML'}</button>
        </div>
      </header>

      {recoverableDraft ? (
        <div className={styles.recovery} role="alert">
          <span>A newer browser recovery draft is available.</span>
          <button type="button" onClick={() => { history.replace(parseStoryboardContent(recoverableDraft.content)); setRecoverableDraft(null); }}>Restore draft</button>
          <button type="button" onClick={() => { draft.clear(); setRecoverableDraft(null); }}>Discard</button>
        </div>
      ) : null}

      <div className={styles.tabs} role="tablist" aria-label="Storyboard sections">
        {([['dialogue', 'Dialogue'], ['characters', 'Characters'], ['shots', 'Shot Script']] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => switchTab(id)}>{label}</button>
        ))}
      </div>
      <div className={styles.body}>
        {tab === 'dialogue' ? <DialogueTab content={history.value} /> : null}
        {tab === 'characters' ? <CharactersTab
          content={history.value}
          onChange={change}
          onGenerate={(characterId) => void generate({ action: 'character-reference', characterId }, characterId)}
          onGenerateMissing={(characterIds) => void (async () => {
            for (const characterId of characterIds) {
              await generate({ action: 'character-reference', characterId }, characterId);
            }
          })()}
          busyKey={busyKey}
          onContinue={() => switchTab('shots')}
        /> : null}
        {tab === 'shots' ? <ShotScriptTab
          content={history.value}
          storyboardId={initialStoryboard.id}
          revision={revision}
          onChange={change}
          onUndo={history.undo}
          onRedo={history.redo}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          onGenerateDirections={() => void generate({ action: 'directions', brief: history.value.directorNotes }, 'directions')}
          onGenerateArtwork={(shotId) => void generate({ action: 'shot-artwork', shotId, brief: history.value.directorNotes }, shotId)}
          busyKey={busyKey}
          onOpenCharacters={() => switchTab('characters')}
          onPreview={(shotId) => { setPreviewShotId(shotId); setPreviewOpen(true); }}
          templateControls={<TemplateControls
            projectId={initialStoryboard.project_id}
            content={history.value}
            hasUnsavedChanges={history.canUndo}
            onLoad={change}
            onMessage={setMessage}
          />}
        /> : null}
      </div>
      <footer className={styles.saveStatus} aria-live="polite">{message || 'All edits are protected by a browser recovery draft.'}</footer>

      {importPreview ? (
        <div className={styles.confirmOverlay} role="dialog" aria-modal="true" aria-label="Confirm Storyboard update">
          <div><h2>Update from saved Script?</h2><p>Dialogue and branches will sync. Character references, artwork, camera direction, timing, and effects stay on matching shots.</p>
            <dl><div><dt>Added</dt><dd>{importPreview.diff.added}</dd></div><div><dt>Removed</dt><dd>{importPreview.diff.removed}</dd></div><div><dt>Changed</dt><dd>{importPreview.diff.invalidated}</dd></div></dl>
            <div className={styles.footerActions}><button type="button" onClick={() => setImportPreview(null)}>Cancel</button><button type="button" onClick={() => void applyImport()}>Update Storyboard</button></div>
          </div>
        </div>
      ) : null}
      {previewOpen ? <PreviewOverlay storyboardId={initialStoryboard.id} content={history.value} shotId={previewShotId} onClose={() => setPreviewOpen(false)} /> : null}
    </main>
  );
}
