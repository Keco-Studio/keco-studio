'use client';

import { useEffect, useMemo, useState } from 'react';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';
import styles from './ScriptStoryboardView.module.css';

const cameraAnimations: Record<StoryboardContent['shots'][number]['cameraMovement'], string> = {
  static: 'none',
  'push-in': 'storyboardPushIn',
  'pull-back': 'storyboardPullBack',
  'pan-left': 'storyboardPanLeft',
  'pan-right': 'storyboardPanRight',
  'tilt-up': 'storyboardTiltUp',
};

const stageAnimationCss = `
@keyframes storyboardPushIn{from{transform:scale(1)}to{transform:scale(1.12)}}
@keyframes storyboardPullBack{from{transform:scale(1.12)}to{transform:scale(1)}}
@keyframes storyboardPanLeft{from{transform:translateX(0)}to{transform:translateX(-7%)}}
@keyframes storyboardPanRight{from{transform:translateX(0)}to{transform:translateX(7%)}}
@keyframes storyboardTiltUp{from{transform:translateY(0)}to{transform:translateY(-7%)}}
@keyframes storyboardFadeIn{from{opacity:0}to{opacity:1}}
@keyframes storyboardShake{0%,100%{transform:translateX(0)}25%,75%{transform:translateX(-5px)}50%{transform:translateX(5px)}}
@keyframes storyboardCharacterEntrance{from{opacity:0;transform:translateX(10%)}to{opacity:1;transform:translateX(0)}}
@keyframes storyboardFadeToDark{from{background:rgba(16,19,26,.18)}to{background:rgba(0,0,0,.82)}}
`;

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
  const [frame, setFrame] = useState({ requestKey: '', html: '', error: '' });
  const requestedShotId = selectedShotId ?? internalShotId;
  const currentIndex = Math.max(0, content.shots.findIndex((shot) => shot.id === requestedShotId));
  const shot = content.shots[currentIndex];
  const currentShotId = shot?.id ?? '';
  const frameRequestKey = shot
    ? `${storyboardId}:${shot.id}:${shot.artwork?.path ?? ''}:${shot.backdrop?.path ?? ''}`
    : '';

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

  useEffect(() => {
    if (!currentShotId) return;
    const abortController = new AbortController();
    void fetch(`/api/storyboards/${storyboardId}/export?shotId=${encodeURIComponent(currentShotId)}`, {
      cache: 'no-store',
      signal: abortController.signal,
    })
      .then((response) => response.ok
        ? response.text()
        : Promise.reject(new Error('Stage preview unavailable')))
      .then((html) => setFrame({ requestKey: frameRequestKey, html, error: '' }))
      .catch((error: unknown) => {
        if (!abortController.signal.aborted) {
          setFrame({
            requestKey: frameRequestKey,
            html: '',
            error: error instanceof Error ? error.message : 'Stage preview unavailable',
          });
        }
      });
    return () => abortController.abort();
  }, [currentShotId, frameRequestKey, storyboardId]);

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
      const nextId = automatic
        ? automatic.targetShotId ?? content.shots[currentIndex + 1]?.id ?? ''
        : '';
      if (automatic && nextId && content.shots.some((item) => item.id === nextId)) {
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
  const frameReady = frame.requestKey === frameRequestKey ? frame.html : '';
  const frameError = frame.requestKey === frameRequestKey ? frame.error : '';
  const cameraAnimationName = reducedMotion ? 'none' : cameraAnimations[shot.cameraMovement];
  const effectAnimationNames = reducedMotion
    ? 'none'
    : [
      shot.effects.includes('fade-in') ? 'storyboardFadeIn' : '',
      shot.effects.includes('camera-shake') ? 'storyboardShake' : '',
    ].filter(Boolean).join(', ') || 'none';
  const effectDurations = [
    shot.effects.includes('fade-in') ? `${shot.durationSeconds}s` : '',
    shot.effects.includes('camera-shake') ? '.35s' : '',
  ].filter(Boolean).join(', ');

  return (
    <section
      className={styles.stageWorkspace}
      role="region"
      aria-label="Storyboard stage"
    >
      <style>{stageAnimationCss}</style>
      <div
        className={styles.stage}
      >
        <div
          className={styles.stageEffectLayer}
          style={{
            animationName: effectAnimationNames,
            animationDuration: reducedMotion ? '0s' : effectDurations || '0s',
            animationIterationCount: shot.effects.includes('camera-shake') && !reducedMotion ? `1, ${Math.max(1, Math.floor(shot.durationSeconds / .35))}` : '1',
            animationTimingFunction: 'ease-out',
          }}
        >
          <div
            className={styles.stageCameraLayer}
            style={{
              animationName: cameraAnimationName,
              animationDuration: reducedMotion ? '0s' : `${shot.durationSeconds}s`,
              animationFillMode: 'both',
              animationTimingFunction: 'ease-in-out',
            }}
          >
            {frameReady ? (
              <iframe
                key={`${shot.id}-${frameRequestKey}`}
                className={styles.stageFrame}
                sandbox="allow-scripts"
                srcDoc={frameReady}
                title={textAlternative}
                tabIndex={-1}
              />
            ) : null}
          </div>
        </div>
        {!frameReady && !frameError ? <span className={styles.stageLoading} role="status">Loading saved shot…</span> : null}
        {frameError ? <span className={styles.stageLoading} role="alert">{frameError}</span> : null}
        <div
          className={styles.stageWash}
          aria-hidden
          style={{
            animationName: reducedMotion || !shot.effects.includes('fade-to-dark') ? 'none' : 'storyboardFadeToDark',
            animationDuration: reducedMotion ? '0s' : `${shot.durationSeconds}s`,
            animationFillMode: 'both',
          }}
        />
        <div className={styles.sceneLabel}>{shot.scene || 'Untitled scene'}</div>
        {visibleCharacters.length ? (
          <div
            className={styles.castOnStage}
            aria-label="Characters on stage"
            style={{
              animationName: reducedMotion || !shot.effects.includes('character-entrance') ? 'none' : 'storyboardCharacterEntrance',
              animationDuration: reducedMotion ? '0s' : `${Math.min(1, shot.durationSeconds)}s`,
              animationFillMode: 'both',
            }}
          >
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
                    const target = branch.targetShotId;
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
                {item.artwork || item.backdrop ? (
                  // Authenticated media stays behind the Storyboard export route.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/storyboards/${storyboardId}/export?shotImageId=${encodeURIComponent(item.id)}`}
                    alt={`${item.scene || 'Untitled scene'} thumbnail`}
                  />
                ) : <span>{String(index + 1).padStart(2, '0')}</span>}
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
