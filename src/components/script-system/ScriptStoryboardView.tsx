'use client';

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import {
  animationEffects,
  cameraMovements,
  type StoryboardContent,
  type StoryboardShot,
} from '@/lib/storyboard-system/schema';
import { PreviewOverlay } from '@/components/storyboard-system/PreviewOverlay';
import { TemplateControls } from '@/components/storyboard-system/TemplateControls';
import { useStoryboardEditorController } from '@/components/storyboard-system/useStoryboardEditorController';
import {
  ScriptCharacterPicker,
  type ScriptCharacterProfile,
} from './ScriptCharacterPicker';
import type { ScriptStoryboardState } from './useScriptStoryboard';
import { StoryboardStage } from './StoryboardStage';
import { characterPortraitUrl } from '@/lib/storyboard-system/cast';
import styles from './ScriptStoryboardView.module.css';

type ResolvedScriptStoryboard = NonNullable<ScriptStoryboardState['storyboard']>;

export type ScriptStoryboardViewProps = {
  storyboard: ResolvedScriptStoryboard;
  userId: string;
  characterProfiles?: ScriptCharacterProfile[];
};

export function ScriptStoryboardPlaceholder({ name }: { name: string }) {
  return (
    <div className={styles.workspace}>
      <header className={styles.toolbar}>
        <div className={styles.identity}>
          <span className={styles.filmMark} aria-hidden><i /><i /><i /></span>
          <div><span>Storyboard</span><h1>{name}</h1></div>
        </div>
      </header>
      <div className={`${styles.layout} ${styles.placeholderLayout}`}>
        <section className={styles.stageColumn} aria-label="Storyboard rehearsal">
          <div className={`${styles.stage} ${styles.placeholderStage}`} aria-hidden />
          <div className={styles.placeholderShots} aria-hidden><span /><span /><span /></div>
        </section>
        <aside className={styles.properties} aria-label="Shot properties">
          <header className={styles.propertyHeader}><h2>Shot properties</h2></header>
          <div className={styles.placeholderFields} aria-hidden><span /><span /><span /><span /></div>
        </aside>
      </div>
    </div>
  );
}

export function mergeSharedCharactersIntoStoryboard(
  content: StoryboardContent,
  profiles: ScriptCharacterProfile[],
): StoryboardContent {
  if (!profiles.length) return content;
  const profileByName = new Map(profiles.map((profile) => (
    [profile.name.trim().toLowerCase(), profile]
  )));
  const existingNames = new Set(content.characters.map((character) => (
    character.name.trim().toLowerCase()
  )));
  const characters = content.characters.map((character) => {
    const profile = profileByName.get(character.name.trim().toLowerCase());
    if (!profile) return character;
    const appearance = profile.appearance || character.appearance;
    const scriptCharacterId = profile.portraitUrl ? profile.id : character.scriptCharacterId;
    if (appearance === character.appearance && scriptCharacterId === character.scriptCharacterId) return character;
    return { ...character, appearance, ...(scriptCharacterId ? { scriptCharacterId } : {}) };
  });
  for (const profile of profiles) {
    const normalizedName = profile.name.trim().toLowerCase();
    if (!normalizedName || existingNames.has(normalizedName)) continue;
    characters.push({
      id: profile.id, name: profile.name, appearance: profile.appearance,
      ...(profile.portraitUrl ? { scriptCharacterId: profile.id } : {}),
    });
    existingNames.add(normalizedName);
  }
  const changed = characters.length !== content.characters.length
    || characters.some((character, index) => character !== content.characters[index]);
  return changed ? { ...content, characters } : content;
}

function useNarrowWorkspace(): boolean {
  const [narrow, setNarrow] = useState(() => (
    typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(max-width: 900px)').matches
  ));

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(max-width: 900px)');
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  return narrow;
}

function updateShot(
  content: StoryboardContent,
  shotId: string,
  change: Partial<StoryboardShot>,
): StoryboardContent {
  return {
    ...content,
    shots: content.shots.map((shot) => shot.id === shotId ? { ...shot, ...change } : shot),
  };
}

const drawerFocusableSelector = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function ShotPropertiesDrawer({
  children,
  onClose,
  returnFocusRef,
}: {
  children: ReactNode;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  const drawerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const returnFocus = returnFocusRef.current;
    drawerRef.current
      ?.querySelector<HTMLElement>('[aria-label="Close shot properties"]')
      ?.focus();
    return () => returnFocus?.focus();
  }, [returnFocusRef]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;

    const focusable = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(drawerFocusableSelector),
    );
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div className={styles.drawerBackdrop}>
      <section
        ref={drawerRef}
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-label="Shot properties"
        onKeyDown={handleKeyDown}
      >
        {children}
      </section>
    </div>,
    document.body,
  );
}

function ShotPropertyPanel({
  content,
  shot,
  storyboard,
  controller,
  onChange,
  onClose,
}: {
  content: StoryboardContent;
  shot: StoryboardShot | undefined;
  storyboard: ResolvedScriptStoryboard;
  controller: ReturnType<typeof useStoryboardEditorController>;
  onChange: (content: StoryboardContent) => void;
  onClose?: () => void;
}) {
  if (!shot) {
    return <div className={styles.emptyProperties}>Add or import a shot to edit its direction.</div>;
  }

  const edit = (change: Partial<StoryboardShot>) => onChange(updateShot(content, shot.id, change));
  const visibleIds = shot.visibleCharacterIds ?? [];
  const effectOptions = [
    ...shot.effects,
    ...animationEffects.filter((effect) => !shot.effects.includes(effect)),
  ];
  const moveCharacter = (characterId: string, direction: -1 | 1) => {
    const index = visibleIds.indexOf(characterId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= visibleIds.length) return;
    const next = [...visibleIds];
    [next[index], next[target]] = [next[target], next[index]];
    edit({ visibleCharacterIds: next });
  };
  const moveEffect = (effect: StoryboardShot['effects'][number], direction: -1 | 1) => {
    const index = shot.effects.indexOf(effect);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= shot.effects.length) return;
    const next = [...shot.effects];
    [next[index], next[target]] = [next[target], next[index]];
    edit({ effects: next });
  };

  return (
    <div className={styles.propertyContent}>
      <header className={styles.propertyHeader}>
        <div><span>Shot {content.shots.findIndex((item) => item.id === shot.id) + 1}</span><h2>Shot properties</h2></div>
        {onClose ? <button type="button" aria-label="Close shot properties" onClick={onClose}>×</button> : null}
      </header>

      <section className={styles.propertySection}>
        <h3>Performance</h3>
        <label>
          Director notes
          <textarea
            rows={3}
            value={content.directorNotes}
            onChange={(event) => onChange({ ...content, directorNotes: event.target.value })}
          />
        </label>
        <label>
          Speaker / character
          <ScriptCharacterPicker
            characters={content.characters}
            selectedName={shot.speaker || 'Narrator'}
            allowNarrator
            onSelect={(speaker) => edit({ speaker })}
            onChangeProfile={(profile) => onChange({
              ...content,
              characters: content.characters.some((character) => character.id === profile.id)
                ? content.characters.map((character) => character.id === profile.id ? profile : character)
                : [...content.characters, profile],
            })}
            onGenerateReference={(characterId) => controller.generate(
              { action: 'character-reference', characterId },
              characterId,
            )}
            onUploadReference={controller.uploadCharacterReference}
            storyboardId={storyboard.id}
            revision={controller.revision}
            busyKey={controller.busyKey}
            generationError={controller.generationError}
            uploadError={controller.referenceUploadError}
            showInlineActions
            triggerLabel="Choose speaker"
            listLabel="Storyboard characters"
          />
        </label>
        <label>
          Dialogue / narration
          <textarea
            rows={4}
            value={shot.dialogue}
            onChange={(event) => edit({ dialogue: event.target.value })}
          />
        </label>
      </section>

      <section className={styles.propertySection}>
        <h3>Stage</h3>
        <label>
          Scene / backdrop
          <input value={shot.scene} onChange={(event) => edit({ scene: event.target.value })} />
        </label>
        <div className={styles.mediaStatus}>
          <span>{shot.artwork
            ? 'Generated artwork ready'
            : shot.backdrop
              ? 'Uploaded backdrop ready'
              : 'No artwork yet'}</span>
          <button
            type="button"
            aria-label="Generate shot artwork"
            disabled={controller.busyKey === shot.id}
            onClick={() => void controller.generate({
              action: 'shot-artwork',
              shotId: shot.id,
              brief: content.directorNotes,
            }, shot.id)}
          >
            {controller.busyKey === shot.id ? 'Generating…' : shot.artwork ? 'Regenerate' : 'Generate art'}
          </button>
        </div>
        <label>
          Upload backdrop image
          <input
            type="file"
            accept="image/*"
            disabled={controller.busyKey === `backdrop-upload:${shot.id}`}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void controller.uploadShotBackdrop(shot.id, file);
            }}
          />
        </label>
        <fieldset className={styles.castPositions}>
          <legend>Character position</legend>
          {content.characters.map((character) => {
            const index = visibleIds.indexOf(character.id);
            const visible = index >= 0;
            return (
              <div key={character.id}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={`Show ${character.name} on stage`}
                    checked={visible}
                    onChange={() => edit({
                      visibleCharacterIds: visible
                        ? visibleIds.filter((id) => id !== character.id)
                        : [...visibleIds, character.id],
                    })}
                  />
                  {characterPortraitUrl(character, storyboard.id, controller.revision) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      className={styles.castPortrait}
                      src={characterPortraitUrl(character, storyboard.id, controller.revision)}
                      alt={`${character.name} stage portrait`}
                    />
                  ) : null}
                  <span>{character.name}</span>
                </label>
                {visible ? <span>Position {index + 1} of {visibleIds.length}</span> : null}
                <div>
                  <button type="button" aria-label={`Move ${character.name} left`} disabled={!visible || index === 0} onClick={() => moveCharacter(character.id, -1)}>←</button>
                  <button type="button" aria-label={`Move ${character.name} right`} disabled={!visible || index === visibleIds.length - 1} onClick={() => moveCharacter(character.id, 1)}>→</button>
                </div>
              </div>
            );
          })}
        </fieldset>
      </section>

      <section className={styles.propertySection}>
        <h3>Direction</h3>
        <div className={styles.inlineFields}>
          <label>
            Duration (seconds)
            <input
              type="number"
              min={1}
              max={60}
              value={shot.durationSeconds}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (Number.isInteger(value) && value >= 1 && value <= 60) edit({ durationSeconds: value });
              }}
            />
          </label>
          <label>
            Camera movement
            <select
              value={shot.cameraMovement}
              onChange={(event) => edit({ cameraMovement: event.target.value as StoryboardShot['cameraMovement'] })}
            >
              {cameraMovements.map((movement) => <option key={movement} value={movement}>{movement}</option>)}
            </select>
          </label>
        </div>
        <fieldset className={styles.effectList}>
          <legend>Ordered effects</legend>
          {effectOptions.map((effect) => {
            const index = shot.effects.indexOf(effect);
            const active = index >= 0;
            return (
              <div key={effect}>
                <label>
                  <input
                    type="checkbox"
                    value={effect}
                    checked={active}
                    onChange={() => edit({ effects: active
                      ? shot.effects.filter((item) => item !== effect)
                      : [...shot.effects, effect] })}
                  />
                  <span>{effect}</span>
                </label>
                <div>
                  <button type="button" aria-label={`Move ${effect} earlier`} disabled={!active || index === 0} onClick={() => moveEffect(effect, -1)}>↑</button>
                  <button type="button" aria-label={`Move ${effect} later`} disabled={!active || index === shot.effects.length - 1} onClick={() => moveEffect(effect, 1)}>↓</button>
                </div>
              </div>
            );
          })}
        </fieldset>
      </section>

      <section className={styles.propertySection}>
        <div className={styles.sectionTitleRow}>
          <h3>Branch exits</h3>
          <button type="button" onClick={() => edit({ branches: [
            ...shot.branches.map((branch) => branch.choiceText.trim()
              ? branch
              : { ...branch, choiceText: 'Continue' }),
            { choiceText: shot.branches.length ? 'New choice' : '', targetShotId: null },
          ] })}>Add exit</button>
        </div>
        {shot.branches.length ? shot.branches.map((branch, index) => (
          <div className={styles.branchEditor} key={`${shot.id}-branch-${index}`}>
            <label>
              Choice {index + 1}
              <input
                value={branch.choiceText}
                placeholder="Blank advances automatically"
                onChange={(event) => edit({ branches: shot.branches.map((item, itemIndex) => itemIndex === index
                  ? { ...item, choiceText: event.target.value }
                  : item) })}
              />
            </label>
            <label>
              Choice {index + 1} target
              <select
                value={branch.targetShotId ?? ''}
                onChange={(event) => edit({ branches: shot.branches.map((item, itemIndex) => itemIndex === index
                  ? { ...item, targetShotId: event.target.value || null }
                  : item) })}
              >
                <option value="">Next shot by order</option>
                {content.shots.map((target, targetIndex) => (
                  <option key={target.id} value={target.id}>{targetIndex + 1} · {target.scene || 'Untitled'}</option>
                ))}
              </select>
            </label>
            <button type="button" aria-label={`Remove choice ${index + 1}`} onClick={() => edit({ branches: shot.branches.filter((_, itemIndex) => itemIndex !== index) })}>Remove</button>
          </div>
        )) : <p className={styles.emptyHint}>No exit: playback continues to the next shot.</p>}
      </section>
    </div>
  );
}

export function ScriptStoryboardView({
  storyboard,
  userId,
  characterProfiles = [],
}: ScriptStoryboardViewProps) {
  const controller = useStoryboardEditorController(storyboard, userId);
  const { content } = controller;
  const [selectedShotId, setSelectedShotId] = useState(content.shots[0]?.id ?? '');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const propertiesTriggerRef = useRef<HTMLButtonElement>(null);
  const narrow = useNarrowWorkspace();
  const drawerModalOpen = narrow && drawerOpen;
  const selectedShot = content.shots.find((shot) => shot.id === selectedShotId) ?? content.shots[0];
  const sourceId = content.source?.libraryId ?? storyboard.source_script_library_id;

  useEffect(() => {
    const merged = mergeSharedCharactersIntoStoryboard(content, characterProfiles);
    if (merged !== content) controller.change(merged);
  }, [characterProfiles, content, controller]);

  const propertyPanel = (onClose?: () => void): ReactNode => (
    <ShotPropertyPanel
      content={content}
      shot={selectedShot}
      storyboard={storyboard}
      controller={controller}
      onChange={controller.change}
      onClose={onClose}
    />
  );

  return (
    <main
      className={styles.workspace}
      inert={drawerModalOpen ? true : undefined}
      aria-hidden={drawerModalOpen ? true : undefined}
    >
      <header className={styles.toolbar}>
        <div className={styles.identity}>
          <span className={styles.filmMark} aria-hidden><i /><i /><i /></span>
          <div><span>Storyboard · revision {controller.revision}</span><h1>{content.name}</h1></div>
        </div>
        <div className={styles.toolbarActions}>
          <button
            type="button"
            disabled={!sourceId || controller.busyKey === 'import'}
            onClick={() => sourceId && void controller.previewImport(sourceId)}
          >
            Update from Script
          </button>
          <button
            type="button"
            aria-label="AI direction"
            disabled={!content.shots.length || controller.busyKey === 'directions'}
            onClick={() => void controller.generate({
              action: 'directions',
              brief: content.directorNotes.trim() || 'Stage this sequence for clear visual storytelling.',
            }, 'directions')}
          >
            AI direction
          </button>
          <button type="button" onClick={controller.undo} disabled={!controller.canUndo}>Undo</button>
          <button type="button" onClick={controller.redo} disabled={!controller.canRedo}>Redo</button>
          <button type="button" aria-label="Full preview" disabled={!content.shots.length} onClick={() => void controller.openPreview()}>Full preview</button>
          <button type="button" disabled={controller.busyKey === 'export'} onClick={() => void controller.exportHtml()}>
            {controller.busyKey === 'export' ? 'Exporting…' : 'Export HTML'}
          </button>
          <button
            ref={propertiesTriggerRef}
            type="button"
            className={styles.propertiesTrigger}
            aria-label="Open shot properties"
            onClick={() => setDrawerOpen(true)}
          >
            Properties
          </button>
        </div>
      </header>

      {controller.recoverableDraft ? (
        <div className={styles.recovery} role="alert">
          <span>A newer browser recovery draft is available.</span>
          <button type="button" onClick={controller.restoreDraft}>Restore draft</button>
          <button type="button" onClick={controller.discardDraft}>Discard</button>
        </div>
      ) : null}

      <div className={styles.layout}>
        <section className={styles.stageColumn} aria-label="Storyboard rehearsal">
          <StoryboardStage
            storyboardId={storyboard.id}
            content={content}
            characterPortraits={Object.fromEntries(characterProfiles.flatMap((profile) => (
              profile.portraitUrl ? [[profile.name, profile.portraitUrl]] : []
            )))}
            selectedShotId={selectedShot?.id}
            onSelectShot={setSelectedShotId}
          />
          <TemplateControls
            projectId={storyboard.project_id}
            content={content}
            hasUnsavedChanges={controller.canUndo}
            onLoad={controller.change}
            onMessage={controller.setMessage}
          />
        </section>
        {!narrow ? (
          <aside className={styles.properties} aria-label="Shot properties">
            {propertyPanel()}
          </aside>
        ) : null}
      </div>

      <footer className={styles.statusBar} aria-live="polite">
        <span>{controller.message || 'Edits autosave and remain protected by a browser recovery draft.'}</span>
        {controller.generationError ? <span role="alert">{controller.generationError}</span> : null}
        {controller.referenceUploadError ? <span role="alert">{controller.referenceUploadError}</span> : null}
        {controller.backdropUploadError ? <span role="alert">{controller.backdropUploadError}</span> : null}
      </footer>

      {drawerModalOpen ? (
        <ShotPropertiesDrawer
          onClose={() => setDrawerOpen(false)}
          returnFocusRef={propertiesTriggerRef}
        >
          {propertyPanel(() => setDrawerOpen(false))}
        </ShotPropertiesDrawer>
      ) : null}

      {controller.importPreview ? (
        <div className={styles.modalBackdrop} role="presentation">
          <section className={styles.confirmDialog} role="dialog" aria-modal="true" aria-label="Confirm Storyboard update">
            <span>Script sync</span>
            <h2>Update from saved Script?</h2>
            <p>Dialogue, characters, and branch exits will sync while matching shot artwork stays in place.</p>
            <dl>
              <div><dt>Added</dt><dd>{controller.importPreview.diff.added}</dd></div>
              <div><dt>Removed</dt><dd>{controller.importPreview.diff.removed}</dd></div>
              <div><dt>Changed</dt><dd>{controller.importPreview.diff.invalidated}</dd></div>
            </dl>
            <div>
              <button type="button" onClick={controller.cancelImport}>Cancel</button>
              <button type="button" onClick={() => void controller.applyImport()}>Update Storyboard</button>
            </div>
          </section>
        </div>
      ) : null}

      {controller.previewOpen ? (
        <PreviewOverlay
          storyboardId={storyboard.id}
          content={content}
          shotId={controller.previewShotId}
          onClose={controller.closePreview}
        />
      ) : null}
    </main>
  );
}
