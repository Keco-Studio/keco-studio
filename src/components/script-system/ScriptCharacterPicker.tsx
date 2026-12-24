'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';
import styles from './ScriptCharacterPicker.module.css';

export type ScriptCharacterProfile = StoryboardContent['characters'][number];

export type ScriptCharacterPickerProps = {
  characters: ScriptCharacterProfile[];
  selectedName?: string;
  allowNarrator?: boolean;
  onSelect(name: string): void;
  onChangeProfile?: (character: ScriptCharacterProfile) => void | Promise<void>;
  onGenerateReference?: (characterId: string) => void | Promise<void>;
  onUploadReference?: (characterId: string, file: File) => void | Promise<void>;
  storyboardId?: string;
  revision?: number;
  busyKey?: string;
  generationError?: string;
  uploadError?: string;
  openByDefault?: boolean;
  showInlineActions?: boolean;
  generateLabel?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  listLabel?: string;
  triggerLabel?: string;
  variant?: 'trigger' | 'strip';
  placement?: 'top' | 'bottom';
};

function avatarTone(name: string): number {
  let value = 0;
  for (let index = 0; index < name.length; index += 1) {
    value = (value * 31 + name.charCodeAt(index)) >>> 0;
  }
  return value % 6;
}

export function ScriptPixelAvatar({ name, tone }: { name: string; tone?: number }) {
  return (
    <span
      className={styles.pixelAvatar}
      data-script-pixel-avatar="true"
      data-tone={tone ?? avatarTone(name)}
      aria-hidden="true"
    >
      <span className={styles.pixelHair} />
      <span className={styles.pixelFace}><i /><i /></span>
      <span className={styles.pixelBody} />
    </span>
  );
}

function newCharacterId(): string {
  const randomId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
  return `character-${randomId}`;
}

export function ScriptCharacterPicker({
  characters,
  selectedName,
  allowNarrator = false,
  onSelect,
  onChangeProfile,
  onGenerateReference,
  onUploadReference,
  storyboardId,
  revision,
  busyKey = '',
  generationError = '',
  uploadError = '',
  openByDefault = false,
  showInlineActions = false,
  generateLabel = 'Generate portrait',
  open: controlledOpen,
  onOpenChange,
  listLabel = 'Characters',
  triggerLabel = 'Choose character',
  variant = 'trigger',
  placement = 'bottom',
}: ScriptCharacterPickerProps) {
  const [internalOpen, setInternalOpen] = useState(openByDefault);
  const open = controlledOpen ?? internalOpen;
  const [activeIndex, setActiveIndex] = useState(0);
  const [profileId, setProfileId] = useState<string | 'new' | null>(null);
  const [name, setName] = useState('');
  const [appearance, setAppearance] = useState('');
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const previousControlledOpenRef = useRef(false);
  const options = useMemo(
    () => allowNarrator
      ? [{ id: '__narrator__', name: 'Narrator' }, ...characters]
      : characters,
    [allowNarrator, characters],
  );
  const editing = profileId && profileId !== 'new'
    ? characters.find((character) => character.id === profileId)
    : undefined;

  const setPickerOpen = (nextOpen: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };

  useEffect(() => {
    if (controlledOpen && !previousControlledOpenRef.current) {
      requestAnimationFrame(() => optionRefs.current[0]?.focus());
    }
    previousControlledOpenRef.current = Boolean(controlledOpen);
  }, [controlledOpen]);

  const openPicker = () => {
    setPickerOpen(!open);
    setActiveIndex(0);
    if (!open) requestAnimationFrame(() => optionRefs.current[0]?.focus());
  };

  const choose = (nextName: string) => {
    onSelect(nextName);
    if (!openByDefault) setPickerOpen(false);
  };

  const onOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!options.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const nextIndex = (index + direction + options.length) % options.length;
      setActiveIndex(nextIndex);
      optionRefs.current[nextIndex]?.focus();
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const nextIndex = event.key === 'Home' ? 0 : options.length - 1;
      setActiveIndex(nextIndex);
      optionRefs.current[nextIndex]?.focus();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const option = options[index];
      if (option) choose(option.name);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      setPickerOpen(false);
      setProfileId(null);
    }
  };

  const beginProfile = (character: ScriptCharacterProfile) => {
    setProfileId(character.id);
    setName(character.name);
    setAppearance(character.appearance);
  };

  const beginCreate = () => {
    setProfileId('new');
    setName('');
    setAppearance('');
  };

  const saveProfile = () => {
    const nextName = name.trim();
    const nextAppearance = appearance.trim();
    if (!nextName || !nextAppearance) return;
    if (editing) {
      void onChangeProfile?.({
        ...editing,
        name: nextName,
        appearance: nextAppearance,
        reference: editing.appearance === nextAppearance ? editing.reference : undefined,
      });
    } else {
      void onChangeProfile?.({ id: newCharacterId(), name: nextName, appearance: nextAppearance });
    }
    setProfileId(null);
  };

  const portraitLabel = (character: ScriptCharacterProfile) => (
    character.reference ? generateLabel.replace(/^Generate\b/, 'Regenerate') : generateLabel
  );

  const referenceBusy = (characterId: string) => (
    busyKey === characterId || busyKey === `reference-upload:${characterId}`
  );

  return (
    <div className={`${styles.root} ${variant === 'strip' ? styles.stripRoot : ''}`}>
      {variant === 'strip' ? (
        <div className={styles.strip} aria-label="Character cast">
          {characters.map((character, index) => (
            <button
              key={character.id}
              type="button"
              className={styles.castPill}
              aria-label={`Cast character ${character.name}`}
              aria-pressed={character.name === selectedName}
              onClick={() => choose(character.name)}
            >
              <ScriptPixelAvatar name={character.name} tone={index} />
              <strong>{character.name}</strong>
            </button>
          ))}
          <button
            type="button"
            className={styles.addCharacter}
            aria-label={triggerLabel}
            aria-expanded={open}
            onClick={openPicker}
          >＋</button>
        </div>
      ) : (
        <button
          type="button"
          className={styles.trigger}
          aria-label={triggerLabel}
          aria-expanded={open}
          onClick={openPicker}
        >
          <ScriptPixelAvatar name={selectedName || 'Character'} />
          <strong>{selectedName || 'Choose character'}</strong>
          <i aria-hidden>⌄</i>
        </button>
      )}

      {open ? (
        <div
          className={styles.attached}
          data-floating={!openByDefault || undefined}
          data-picker-placement={placement}
        >
          <div className={styles.popover}>
            <div className={styles.popoverHeader}>
              <span>Cast</span>
              {onChangeProfile ? <button type="button" onClick={beginCreate}>Add character</button> : null}
            </div>
            <div
              className={styles.listbox}
              role="listbox"
              aria-label={listLabel}
            >
              {options.length ? options.map((option, index) => {
                const character = 'appearance' in option ? option : undefined;
                const selected = option.name === selectedName;
                return (
                  <div
                    className={styles.optionRow}
                    data-active={index === activeIndex || undefined}
                    key={option.id}
                  >
                    <button
                      ref={(node) => { optionRefs.current[index] = node; }}
                      type="button"
                      className={styles.option}
                      role="option"
                      aria-label={option.name}
                      aria-selected={selected}
                      tabIndex={index === activeIndex ? 0 : -1}
                      onMouseEnter={() => setActiveIndex(index)}
                      onFocus={() => setActiveIndex(index)}
                      onKeyDown={(event) => onOptionKeyDown(event, index)}
                      onClick={() => choose(option.name)}
                    >
                      {character?.reference && storyboardId ? (
                        // Private media remains behind the authenticated Storyboard export route.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={`/api/storyboards/${storyboardId}/export?characterId=${encodeURIComponent(character.id)}&revision=${revision ?? 0}`}
                          alt={`${character.name} reference`}
                        />
                      ) : <ScriptPixelAvatar name={option.name} />}
                      <h3>{option.name}</h3>
                      {character ? <small>{character.appearance || 'Add appearance notes'}</small> : <small>Scene direction</small>}
                    </button>
                    {character && (onChangeProfile || (showInlineActions && onGenerateReference)) ? (
                      <div className={styles.rowActions}>
                        {onChangeProfile ? <button type="button" aria-label="Edit profile" onClick={() => beginProfile(character)}>Edit profile</button> : null}
                        {showInlineActions && onGenerateReference ? (
                          <button
                            type="button"
                            aria-label={`${generateLabel} for ${character.name}`}
                            disabled={referenceBusy(character.id)}
                            onClick={() => void onGenerateReference(character.id)}
                          >
                            {busyKey === character.id ? 'Generating…' : portraitLabel(character)}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              }) : <p className={styles.empty}>Add a character to begin.</p>}
            </div>
          </div>

          {profileId && onChangeProfile ? (
            <section
              className={styles.panel}
              role="dialog"
              aria-label={editing ? `${editing.name} profile` : 'New character profile'}
            >
              <header>
                <div><span>Character profile</span><h2>{editing?.name || 'New character'}</h2></div>
                <button type="button" aria-label="Close character profile" onClick={() => setProfileId(null)}>×</button>
              </header>
              {editing ? (
                <div className={styles.portrait}>
                  {editing.reference && storyboardId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/storyboards/${storyboardId}/export?characterId=${encodeURIComponent(editing.id)}&revision=${revision ?? 0}`}
                      alt={`${editing.name} reference`}
                    />
                  ) : <span>No portrait yet</span>}
                </div>
              ) : null}
              <label>Name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
              <label>Appearance<textarea rows={4} value={appearance} onChange={(event) => setAppearance(event.target.value)} /></label>
              {(uploadError || generationError) && editing ? (
                <p className={styles.error} role="alert">{uploadError || generationError}</p>
              ) : null}
              <div className={styles.panelActions}>
                <button type="button" className={styles.primary} data-variant="primary" onClick={saveProfile}>Save profile</button>
                <button type="button" data-variant="secondary" onClick={() => setProfileId(null)}>Cancel</button>
                {editing && onUploadReference ? (
                  <label
                    className={styles.upload}
                    data-disabled={busyKey === `reference-upload:${editing.id}` || undefined}
                  >
                    {busyKey === `reference-upload:${editing.id}` ? 'Uploading…' : 'Upload portrait'}
                    <input
                      className={styles.fileInput}
                      type="file"
                      aria-label="Upload portrait"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={referenceBusy(editing.id)}
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = '';
                        if (file) void onUploadReference(editing.id, file);
                      }}
                    />
                  </label>
                ) : null}
                {editing && onGenerateReference ? (
                  <>
                    <button
                      type="button"
                      aria-label={busyKey === editing.id
                        ? `${generateLabel.replace(/^Generate\b/, 'Generating')} for ${editing.name}`
                        : `${portraitLabel(editing)} for ${editing.name}`}
                      disabled={referenceBusy(editing.id)}
                      onClick={() => void onGenerateReference(editing.id)}
                    >
                      {busyKey === editing.id ? 'Generating…' : portraitLabel(editing)}
                    </button>
                  </>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
