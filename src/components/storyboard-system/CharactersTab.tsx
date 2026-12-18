'use client';

import { useState } from 'react';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';
import styles from './StoryboardEditor.module.css';

export function CharactersTab({
  content,
  onChange,
  onGenerate,
  onGenerateMissing,
  busyKey,
  storyboardId,
  revision,
  generationError,
  onContinue,
}: {
  content: StoryboardContent;
  onChange: (content: StoryboardContent) => void;
  onGenerate: (characterId: string) => void;
  onGenerateMissing: (characterIds: string[]) => void;
  busyKey: string;
  storyboardId: string;
  revision: number;
  generationError: string;
  onContinue: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [appearance, setAppearance] = useState('');
  const missing = content.characters.filter((character) => !character.reference);

  const save = () => {
    const nextName = name.trim();
    const nextAppearance = appearance.trim();
    if (!nextName || !nextAppearance) return;
    if (editingId) {
      onChange({
        ...content,
        characters: content.characters.map((character) =>
          character.id === editingId
            ? { ...character, name: nextName, appearance: nextAppearance, reference: character.appearance === nextAppearance ? character.reference : undefined }
            : character),
      });
    } else {
      onChange({
        ...content,
        characters: [...content.characters, {
          id: `character-${crypto.randomUUID()}`,
          name: nextName,
          appearance: nextAppearance,
        }],
      });
    }
    setEditingId(null);
    setAdding(false);
    setName('');
    setAppearance('');
  };

  return (
    <section className={styles.tabPanel} role="tabpanel" aria-label="Characters panel">
      <header className={styles.sectionHeader}>
        <div><span className={styles.kicker}>Shared visual cast</span><h2>Characters</h2></div>
        <p>Character names and available descriptions are brought in automatically from the parsed Script. Add art or refine the profiles here.</p>
      </header>
      <div className={styles.actionBar}>
        <button type="button" onClick={() => { setAdding(true); setEditingId(null); setName(''); setAppearance(''); }}>Add character</button>
        <button type="button" disabled={!missing.length || Boolean(busyKey)} onClick={() => onGenerateMissing(missing.map((character) => character.id))}>Generate missing references ({missing.length})</button>
      </div>
      {generationError ? <p className={styles.generationError} role="alert">{generationError}</p> : null}
      {adding ? (
        <div className={styles.profileEditor}>
          <label>Name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label>Appearance<textarea rows={3} value={appearance} onChange={(event) => setAppearance(event.target.value)} /></label>
          <button className={styles.primaryAction} data-variant="primary" type="button" onClick={save}>Save profile</button><button className={styles.secondaryAction} data-variant="secondary" type="button" onClick={() => setAdding(false)}>Cancel</button>
        </div>
      ) : null}
      <div className={styles.characterGrid} aria-label="Character designs">
        {content.characters.map((character) => {
          const editing = editingId === character.id;
          return (
            <article key={character.id}>
              <div className={styles.portrait}>
                {character.reference ? (
                  // Private Storyboard media is served by the authenticated export endpoint.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/storyboards/${storyboardId}/export?characterId=${encodeURIComponent(character.id)}&revision=${revision}`}
                    alt={`${character.name} reference`}
                  />
                ) : <span>No reference art yet</span>}
              </div>
              {editing ? (
                <div className={styles.profileEditor}>
                  <label>Name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
                  <label>Appearance<textarea rows={3} value={appearance} onChange={(event) => setAppearance(event.target.value)} /></label>
                  <button className={styles.primaryAction} data-variant="primary" type="button" onClick={save}>Save profile</button><button className={styles.secondaryAction} data-variant="secondary" type="button" onClick={() => setEditingId(null)}>Cancel</button>
                </div>
              ) : (
                <>
                  <h3>{character.name}</h3><p>{character.appearance}</p>
                  <div className={styles.cardActions}>
                    <button type="button" onClick={() => { setEditingId(character.id); setAdding(false); setName(character.name); setAppearance(character.appearance); }}>Edit profile</button>
                    <button type="button" aria-label={`Generate reference for ${character.name}`} disabled={busyKey === character.id} onClick={() => onGenerate(character.id)}>{busyKey === character.id ? 'Generating…' : character.reference ? 'Regenerate reference' : 'Generate reference'}</button>
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>
      <div className={styles.footerActions}><button type="button" onClick={onContinue}>Continue to Shot Script</button></div>
    </section>
  );
}
