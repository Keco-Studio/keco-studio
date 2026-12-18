'use client';

import { useMemo, useState, type ReactNode } from 'react';
import type { StoryboardContent, StoryboardShot } from '@/lib/storyboard-system/schema';
import { InlineShotPreview } from './InlineShotPreview';
import styles from './StoryboardEditor.module.css';

export function ShotScriptTab({
  content,
  storyboardId,
  revision,
  onChange,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onGenerateArtwork,
  busyKey,
  onPreview,
  templateControls,
}: {
  content: StoryboardContent;
  storyboardId: string;
  revision: number;
  onChange: (content: StoryboardContent) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onGenerateArtwork: (shotId: string) => void;
  busyKey: string;
  onPreview: (shotId?: string) => void;
  templateControls?: ReactNode;
}) {
  const [selectedId, setSelectedId] = useState(content.shots[0]?.id ?? '');
  const effectiveSelectedId = content.shots.some((shot) => shot.id === selectedId)
    ? selectedId
    : content.shots[0]?.id ?? '';
  const selectedIndex = Math.max(0, content.shots.findIndex((shot) => shot.id === effectiveSelectedId));
  const shot = content.shots[selectedIndex];
  const branchTargets = useMemo(() => content.shots.map((item, index) => ({
    value: item.id,
    label: `${index + 1} · ${item.scene || 'Untitled scene'}`,
  })), [content.shots]);

  const edit = (change: Partial<StoryboardShot>) => {
    if (!shot) return;
    onChange({
      ...content,
      shots: content.shots.map((item) => item.id === shot.id ? { ...item, ...change } : item),
    });
  };

  const addShot = () => {
    const id = `shot-${crypto.randomUUID()}`;
    onChange({
      ...content,
      shots: [...content.shots, {
        id,
        sourceRowId: null,
        scene: shot?.scene ?? '',
        speaker: '',
        dialogue: '',
        durationSeconds: 3,
        cameraMovement: 'static',
        effects: ['fade-in'],
        branches: [],
      }],
    });
    setSelectedId(id);
  };

  return (
    <section className={styles.tabPanel} role="tabpanel" aria-label="Shot Script panel">
      <header className={styles.sectionHeader}>
        <div><span className={styles.kicker}>Playable sequence</span><h2>Shot Script</h2></div>
        <p>Stage each beat, then run the whole branch as an interactive preview.</p>
      </header>

      <div className={styles.actionBar}>
        <button type="button" onClick={() => onPreview(selectedId)} disabled={!shot}>Quick preview</button>
        <button type="button" onClick={onUndo} disabled={!canUndo}>Undo</button>
        <button type="button" onClick={onRedo} disabled={!canRedo}>Redo</button>
      </div>

      <div className={styles.directorRow}>
        <label>Director’s notes<input maxLength={1000} value={content.directorNotes} placeholder="Describe the visual mood and scene artwork." onChange={(event) => onChange({ ...content, directorNotes: event.target.value })} /></label>
      </div>

      {templateControls}

      <div className={styles.shotPicker}>
        <label>Current shot<select value={shot?.id ?? ''} onChange={(event) => setSelectedId(event.target.value)}>
          {content.shots.map((item, index) => <option key={item.id} value={item.id}>{index + 1} · {item.scene || 'Untitled'} · {item.dialogue.slice(0, 42) || 'Empty shot'}</option>)}
        </select></label>
        <button type="button" onClick={addShot}>Add shot</button>
      </div>

      {!shot ? <div className={styles.empty}>No shots yet. Generate from Script or add one.</div> : (
        <div className={styles.shotEditor}>
          <div className={styles.fieldGrid}>
            <label>Scene<input value={shot.scene} onChange={(event) => edit({ scene: event.target.value })} /></label>
            <label>Speaker<select value={shot.speaker} onChange={(event) => edit({ speaker: event.target.value })}>
              <option value="">Narrator</option>
              {content.characters.map((character) => <option key={character.id} value={character.name}>{character.name}</option>)}
              {shot.speaker && !content.characters.some((character) => character.name === shot.speaker) ? <option value={shot.speaker}>{shot.speaker}</option> : null}
            </select></label>
            <label className={styles.wide}>Dialogue<textarea aria-label="Dialogue" rows={4} value={shot.dialogue} onChange={(event) => edit({ dialogue: event.target.value })} /></label>
          </div>

          <section className={styles.branches}>
            <div className={styles.subhead}><div><h3>Next shot / Dialogue branches</h3><p>Leave choice text blank to advance automatically.</p></div><button type="button" onClick={() => edit({ branches: [...shot.branches, { choiceText: '', targetShotId: null }] })}>Add branch</button></div>
            {shot.branches.map((branch, branchIndex) => (
              <div className={styles.branchRow} key={`${shot.id}-${branchIndex}`}>
                <label>Choice text<input placeholder="Leave blank to advance automatically." value={branch.choiceText} onChange={(event) => edit({ branches: shot.branches.map((item, index) => index === branchIndex ? { ...item, choiceText: event.target.value } : item) })} /></label>
                <label>Target shot<select value={branch.targetShotId ?? ''} onChange={(event) => edit({ branches: shot.branches.map((item, index) => index === branchIndex ? { ...item, targetShotId: event.target.value || null } : item) })}><option value="">None</option>{branchTargets.map((target) => <option key={target.value} value={target.value}>{target.label}</option>)}</select></label>
                <button type="button" aria-label={`Remove branch ${branchIndex + 1}`} onClick={() => edit({ branches: shot.branches.filter((_, index) => index !== branchIndex) })}>Remove</button>
              </div>
            ))}
          </section>

          <div className={styles.artworkRow}>
            <div><h3>{shot.artwork ? 'Scene artwork ready' : 'Generate scene artwork · PixelLab'}</h3><p>Illustrates the selected shot. Existing art remains if generation fails.</p></div>
            <button type="button" disabled={busyKey === shot.id} onClick={() => onGenerateArtwork(shot.id)}>{busyKey === shot.id ? 'Generating…' : shot.artwork ? 'Regenerate artwork' : 'Generate artwork'}</button>
          </div>
          <InlineShotPreview storyboardId={storyboardId} shotId={shot.id} revision={revision} />
        </div>
      )}
    </section>
  );
}
