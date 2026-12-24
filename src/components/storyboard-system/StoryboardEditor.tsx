'use client';

import { useState } from 'react';
import { DialogueTab } from './DialogueTab';
import { CharactersTab } from './CharactersTab';
import { ShotScriptTab } from './ShotScriptTab';
import { PreviewOverlay } from './PreviewOverlay';
import { ScriptSourcePicker } from './ScriptSourcePicker';
import { TemplateControls } from './TemplateControls';
import { mergeScriptCharacters, scriptCharacters } from '@/lib/storyboard-system/reconcile';
import type { StoryboardRow } from '@/lib/storyboard-system/storyboardService';
import { useStoryboardEditorController } from './useStoryboardEditorController';
import styles from './StoryboardEditor.module.css';

type Tab = 'dialogue' | 'characters' | 'shots';
type PendingCharacterArtAction =
  | { kind: 'preview'; shotId?: string }
  | { kind: 'artwork'; shotId: string };

export function StoryboardEditor({ initialStoryboard, userId }: {
  initialStoryboard: StoryboardRow;
  userId: string;
}) {
  const controller = useStoryboardEditorController(initialStoryboard, userId);
  const {
    content,
    revision,
    busyKey,
    message,
    generationError,
    referenceUploadError,
    importPreview,
    recoverableDraft,
    previewOpen,
    previewShotId,
    change,
    generate,
    previewImport,
    applyImport,
    exportHtml,
  } = controller;
  const [tab, setTab] = useState<Tab>('dialogue');
  const [pendingCharacterArtAction, setPendingCharacterArtAction] = useState<PendingCharacterArtAction | null>(null);

  const switchTab = (next: Tab) => {
    controller.persistDraft();
    if (next === 'characters') {
      const detected = scriptCharacters(content.dialogue.map((line) => ({
        id: line.sourceRowId,
        values: { Name: line.speaker, Content: line.text },
      })));
      const characters = mergeScriptCharacters(content.characters, detected);
      if (characters.length !== content.characters.length) {
        change({ ...content, characters });
      }
    }
    setTab(next);
  };

  const runCharacterArtAction = (action: PendingCharacterArtAction) => {
    if (action.kind === 'artwork') {
      void generate({ action: 'shot-artwork', shotId: action.shotId, brief: content.directorNotes }, action.shotId);
      return;
    }
    void controller.openPreview(action.shotId);
  };

  const requestCharacterArtAction = (action: PendingCharacterArtAction) => {
    if (content.characters.some((character) => !character.reference)) {
      setPendingCharacterArtAction(action);
      return;
    }
    runCharacterArtAction(action);
  };

  return (
    <main className={styles.editor}>
      <header className={styles.editorHeader}>
        <div className={styles.identity}>
          <span className={styles.filmMark} aria-hidden><i /><i /><i /></span>
          <div><span>Storyboard file · revision {revision}</span><h1>{content.name}</h1></div>
        </div>
        <div className={styles.headerActions}>
          <ScriptSourcePicker
            projectId={initialStoryboard.project_id}
            currentSourceId={content.source?.libraryId ?? null}
            busy={busyKey === 'import'}
            onPreview={(scriptLibraryId) => void previewImport(scriptLibraryId)}
          />
          <button type="button" aria-label="Full preview" onClick={() => requestCharacterArtAction({ kind: 'preview' })} disabled={!content.shots.length}>Full preview</button>
          <button type="button" onClick={() => void exportHtml()} disabled={busyKey === 'export'}>{busyKey === 'export' ? 'Exporting…' : 'Export HTML'}</button>
        </div>
      </header>

      {recoverableDraft ? (
        <div className={styles.recovery} role="alert">
          <span>A newer browser recovery draft is available.</span>
          <button type="button" onClick={controller.restoreDraft}>Restore draft</button>
          <button type="button" onClick={controller.discardDraft}>Discard</button>
        </div>
      ) : null}

      <div className={styles.tabs} role="tablist" aria-label="Storyboard sections">
        {([['dialogue', 'Dialogue'], ['characters', 'Characters'], ['shots', 'Shot Script']] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => switchTab(id)}>{label}</button>
        ))}
      </div>
      <div className={styles.body}>
        {tab === 'dialogue' ? <DialogueTab content={content} /> : null}
        {tab === 'characters' ? <CharactersTab
          content={content}
          onChange={change}
          onGenerate={(characterId) => void generate({ action: 'character-reference', characterId }, characterId)}
          onGenerateMissing={(characterIds) => void (async () => {
            for (const characterId of characterIds) {
              await generate({ action: 'character-reference', characterId }, characterId);
            }
          })()}
          onUpload={controller.uploadCharacterReference}
          busyKey={busyKey}
          storyboardId={initialStoryboard.id}
          revision={revision}
          generationError={generationError}
          uploadError={referenceUploadError}
          onContinue={() => switchTab('shots')}
        /> : null}
        {tab === 'shots' ? <ShotScriptTab
          content={content}
          storyboardId={initialStoryboard.id}
          revision={revision}
          onChange={change}
          onUndo={controller.undo}
          onRedo={controller.redo}
          canUndo={controller.canUndo}
          canRedo={controller.canRedo}
          onGenerateArtwork={(shotId) => requestCharacterArtAction({ kind: 'artwork', shotId })}
          busyKey={busyKey}
          onPreview={(shotId) => requestCharacterArtAction({ kind: 'preview', shotId })}
          templateControls={<TemplateControls
            projectId={initialStoryboard.project_id}
            content={content}
            hasUnsavedChanges={controller.canUndo}
            onLoad={change}
            onMessage={controller.setMessage}
          />}
        /> : null}
      </div>
      <footer className={styles.saveStatus} aria-live="polite">{message || 'All edits are protected by a browser recovery draft.'}</footer>

      {importPreview ? (
        <div className={styles.confirmOverlay} role="dialog" aria-modal="true" aria-label="Confirm Storyboard update">
          <div><h2>Update from saved Script?</h2><p>Dialogue, parsed characters, and branches will sync. Existing character references and matching shot artwork stay in place.</p>
            <dl><div><dt>Added</dt><dd>{importPreview.diff.added}</dd></div><div><dt>Removed</dt><dd>{importPreview.diff.removed}</dd></div><div><dt>Changed</dt><dd>{importPreview.diff.invalidated}</dd></div></dl>
            <div className={styles.footerActions}><button type="button" onClick={controller.cancelImport}>Cancel</button><button type="button" onClick={() => void applyImport()}>Update Storyboard</button></div>
          </div>
        </div>
      ) : null}
      {pendingCharacterArtAction ? (
        <div className={styles.confirmOverlay} role="alertdialog" aria-modal="true" aria-label="Character artwork needed">
          <div>
            <h2>Character artwork needed</h2>
            <p>{content.characters.filter((character) => !character.reference).length} character reference{content.characters.filter((character) => !character.reference).length === 1 ? ' is' : 's are'} missing. You can prepare character art first or continue without it.</p>
            <div className={styles.footerActions}>
              <button type="button" onClick={() => { setPendingCharacterArtAction(null); switchTab('characters'); }}>Go to Characters</button>
              <button type="button" onClick={() => { const action = pendingCharacterArtAction; setPendingCharacterArtAction(null); runCharacterArtAction(action); }}>Continue anyway</button>
            </div>
          </div>
        </div>
      ) : null}
      {previewOpen ? <PreviewOverlay storyboardId={initialStoryboard.id} content={content} shotId={previewShotId} onClose={controller.closePreview} /> : null}
    </main>
  );
}
