'use client';

import { useEffect, useMemo, useState } from 'react';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';
import styles from './ScriptStoryboardView.module.css';

export type StoryboardStageProps = {
  storyboardId: string;
  content: StoryboardContent;
  selectedShotId?: string;
  onSelectShot?: (shotId: string) => void;
};

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => (
    typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ));

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  return reduced;
}

export function StoryboardStage({
  storyboardId,
  content,
  selectedShotId,
  onSelectShot,
}: StoryboardStageProps) {
  const [internalShotId, setInternalShotId] = useState(content.shots[0]?.id ?? '');
  const [playing, setPlaying] = useState(false);
  const reducedMotion = useReducedMotion();
  const requestedShotId = selectedShotId ?? internalShotId;
  const currentIndex = Math.max(0, content.shots.findIndex((shot) => shot.id === requestedShotId));
  const shot = content.shots[currentIndex];
  const currentShotId = shot?.id ?? '';

  const characters = useMemo(
    () => new Map(content.characters.map((character) => [character.id, character])),
    [content.characters],
  );

  useEffect(() => {
    if (!content.shots.length) {
      setPlaying(false);
      return;
    }
    if (!content.shots.some((item) => item.id === requestedShotId)) {
      const firstId = content.shots[0].id;
      setInternalShotId(firstId);
      onSelectShot?.(firstId);
    }
  }, [content.shots, onSelectShot, requestedShotId]);

  const select = (shotId: string, stopPlayback = true) => {
    if (stopPlayback) setPlaying(false);
    setInternalShotId(shotId);
    onSelectShot?.(shotId);
  };

  useEffect(() => {
    if (!playing || !shot) return;
    const timer = window.setTimeout(() => {
      const automatic = shot.branches.length === 1
        && !shot.branches[0].choiceText.trim()
        ? shot.branches[0]
        : null;
      const nextId = automatic?.targetShotId
        ?? content.shots[currentIndex + 1]?.id
        ?? '';
      if ((shot.branches.length === 0 || automatic) && nextId) {
        select(nextId, false);
      } else {
        setPlaying(false);
      }
    }, shot.durationSeconds * 1_000);
    return () => window.clearTimeout(timer);
    // `select` intentionally resolves the latest callback at the end of each shot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content.shots, currentIndex, playing, shot]);

  if (!shot) {
    return (
      <section className={styles.emptyStage} role="status">
        <strong>No shots yet</strong>
        <span>Update from Script or load a template to begin staging.</span>
      </section>
    );
  }

  const visibleCharacters = (shot.visibleCharacterIds ?? [])
    .map((id) => characters.get(id))
    .filter((character) => Boolean(character));
  const textAlternative = `${shot.scene || 'Untitled scene'} · ${shot.speaker || 'Narrator'} · ${shot.dialogue || 'No dialogue'}`;

  return (
    <section
      className={styles.stageWorkspace}
      role="region"
      aria-label="Storyboard stage"
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
    >
      <div
        className={styles.stage}
        data-camera={shot.cameraMovement}
        data-effects={reducedMotion ? '' : shot.effects.join(' ')}
      >
        <iframe
          key={`${shot.id}-${shot.artwork?.path ?? shot.backdrop?.path ?? 'unpainted'}`}
          className={styles.stageFrame}
          src={`/api/storyboards/${storyboardId}/export?shotId=${encodeURIComponent(shot.id)}`}
          title={textAlternative}
          tabIndex={-1}
        />
        <div className={styles.stageWash} aria-hidden />
        <div className={styles.sceneLabel}>{shot.scene || 'Untitled scene'}</div>
        {visibleCharacters.length ? (
          <div className={styles.castOnStage} aria-label="Characters on stage">
            {visibleCharacters.map((character) => character ? (
              character.reference ? (
                // Authenticated media is never exposed as a public storage URL.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={character.id}
                  src={`/api/storyboards/${storyboardId}/export?characterId=${encodeURIComponent(character.id)}`}
                  alt={character.name}
                />
              ) : <span key={character.id} aria-label={character.name}>{character.name.charAt(0)}</span>
            ) : null)}
          </div>
        ) : null}
        <div className={styles.dialogueOverlay}>
          <strong>{shot.speaker || 'Narrator'}</strong>
          <p>{shot.dialogue || 'No dialogue for this shot.'}</p>
          {shot.branches.some((branch) => branch.choiceText.trim()) ? (
            <div className={styles.stageChoices}>
              {shot.branches.filter((branch) => branch.choiceText.trim()).map((branch, index) => (
                <button
                  type="button"
                  key={`${shot.id}-choice-${index}`}
                  onClick={() => {
                    const target = branch.targetShotId ?? content.shots[currentIndex + 1]?.id;
                    if (target && content.shots.some((item) => item.id === target)) select(target);
                  }}
                >
                  {branch.choiceText}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <div className={styles.playbackBar}>
        <button
          type="button"
          aria-label="Previous shot"
          disabled={currentIndex === 0}
          onClick={() => select(content.shots[currentIndex - 1].id)}
        >
          <span aria-hidden>←</span>
        </button>
        <button
          type="button"
          className={styles.playButton}
          aria-label={playing ? 'Pause Storyboard' : 'Play Storyboard'}
          onClick={() => setPlaying((current) => !current)}
        >
          <span aria-hidden>{playing ? 'Ⅱ' : '▶'}</span>
        </button>
        <button
          type="button"
          aria-label="Next shot"
          disabled={currentIndex === content.shots.length - 1}
          onClick={() => select(content.shots[currentIndex + 1].id)}
        >
          <span aria-hidden>→</span>
        </button>
        <span className={styles.shotCount}>{currentIndex + 1} / {content.shots.length}</span>
      </div>

      <div className={styles.shotStrip} role="list" aria-label="Storyboard shots">
        {content.shots.map((item, index) => {
          const sceneStart = index === 0 || content.shots[index - 1].scene !== item.scene;
          return (
            <div role="listitem" key={item.id}>
              <button
                type="button"
                aria-label={`Shot ${index + 1}`}
                aria-current={item.id === currentShotId ? 'true' : undefined}
                data-scene-start={sceneStart ? 'true' : undefined}
                onClick={() => select(item.id)}
              >
                <span>{String(index + 1).padStart(2, '0')}</span>
                <strong>{item.scene || 'Untitled'}</strong>
                <small>{item.speaker || 'Narrator'}</small>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
