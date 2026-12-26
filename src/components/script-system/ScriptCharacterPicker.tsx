'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';
import { characterPortraitUrl } from '@/lib/storyboard-system/cast';
import styles from './ScriptCharacterPicker.module.css';

export type ScriptCharacterStaging = 'auto' | 'left' | 'right';

export type ScriptCharacterProfile = StoryboardContent['characters'][number] & {
  portraitUrl?: string;
  avatarPreset?: string;
  hairColor?: string;
  clothingColor?: string;
  staging?: ScriptCharacterStaging;
  sourceLibraryId?: string;
  sourceAssetId?: string;
};

export type ScriptCharacterPortraitOptions = { generate: boolean; file?: File };

export type ScriptCharacterLibraryTable = {
  id: string;
  name: string;
  characters: Array<{
    id: string;
    name: string;
    appearance?: string;
  }>;
};

export type ScriptCharacterPickerProps = {
  characters: ScriptCharacterProfile[];
  selectedName?: string;
  allowNarrator?: boolean;
  onSelect(name: string): void;
  onChangeProfile?: (character: ScriptCharacterProfile) => void | Promise<void>;
  onCreateCharacter?: (character: ScriptCharacterProfile, options: ScriptCharacterPortraitOptions) => Promise<void>;
  onGenerateReference?: (characterId: string, profile?: ScriptCharacterProfile) => void | Promise<void>;
  onUploadReference?: (characterId: string, file: File, profile?: ScriptCharacterProfile) => void | Promise<void>;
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
  libraryTables?: ScriptCharacterLibraryTable[];
  onImportCharacters?: (
    characters: ScriptCharacterLibraryTable['characters'],
    libraryId: string,
  ) => void | Promise<void>;
};

const AVATAR_PRESETS = ['man', 'lass', 'hat'] as const;
const HAIR_COLORS = ['#5a3722', '#26202b', '#c98a35', '#a63d2a', '#d8d3c8'] as const;
const CLOTHING_COLORS = ['#1593f5', '#c2410c', '#15803d', '#7c3aed', '#be185d', '#0f766e', '#a16207', '#475569'] as const;

function avatarTone(name: string): number {
  let value = 0;
  for (let index = 0; index < name.length; index += 1) {
    value = (value * 31 + name.charCodeAt(index)) >>> 0;
  }
  return value % 6;
}

export function ScriptPixelAvatar({
  name,
  tone,
  avatarPreset,
  hairColor,
  clothingColor,
  size,
  portraitUrl,
}: {
  name: string;
  tone?: number;
  avatarPreset?: string;
  hairColor?: string;
  clothingColor?: string;
  size?: 'large';
  portraitUrl?: string;
}) {
  const customStyle = {
    ...(hairColor ? { '--pixel-hair': hairColor } : {}),
    ...(clothingColor ? { '--pixel-shirt': clothingColor } : {}),
  } as CSSProperties;
  if (portraitUrl) {
    return <Image unoptimized width={34} height={34} className={styles.portraitAvatar} src={portraitUrl} alt={`${name} portrait`} />;
  }
  return (
    <span
      className={styles.pixelAvatar}
      data-script-pixel-avatar="true"
      data-tone={tone ?? avatarTone(name)}
      data-avatar-preset={avatarPreset}
      data-avatar-size={size}
      style={customStyle}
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
  onCreateCharacter,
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
  libraryTables = [],
  onImportCharacters,
}: ScriptCharacterPickerProps) {
  const [internalOpen, setInternalOpen] = useState(openByDefault);
  const open = controlledOpen ?? internalOpen;
  const [activeIndex, setActiveIndex] = useState(0);
  const [profileId, setProfileId] = useState<string | 'new' | null>(null);
  const [name, setName] = useState('');
  const [appearance, setAppearance] = useState('');
  const [creationModalOpen, setCreationModalOpen] = useState(false);
  const [creationTab, setCreationTab] = useState<'create' | 'library'>('create');
  const [creationName, setCreationName] = useState('');
  const [creationAppearance, setCreationAppearance] = useState('');
  const [creationFile, setCreationFile] = useState<File>();
  const [creationPreview, setCreationPreview] = useState('');
  const [autoGenerate, setAutoGenerate] = useState(true);
  const [creationBusy, setCreationBusy] = useState(false);
  const [creationError, setCreationError] = useState('');
  const [avatarPreset, setAvatarPreset] = useState<string>(AVATAR_PRESETS[0]);
  const [hairColor, setHairColor] = useState<string>(HAIR_COLORS[0]);
  const [clothingColor, setClothingColor] = useState<string>(CLOTHING_COLORS[0]);
  const [staging, setStaging] = useState<ScriptCharacterStaging>('auto');
  const [libraryId, setLibraryId] = useState(libraryTables[0]?.id ?? '');
  const [selectedLibraryCharacterIds, setSelectedLibraryCharacterIds] = useState<string[]>([]);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  const creationNameRef = useRef<HTMLInputElement | null>(null);
  const profilePanelRef = useRef<HTMLElement | null>(null);
  const previousControlledOpenRef = useRef(false);
  const options = useMemo(
    () => allowNarrator
      ? [{ id: '__narrator__', name: 'Narrator' }, ...characters]
      : characters,
    [allowNarrator, characters],
  );
  const editing = profileId && profileId !== 'new'
    ? characters.find((character) => character.id === profileId)
      ?? characters.find((character) => character.name === name)
    : undefined;
  const editedProfile = editing ? {
    ...editing,
    name: name.trim(),
    appearance: appearance.trim(),
    reference: editing.appearance === appearance.trim() ? editing.reference : undefined,
  } : undefined;
  const profileModalOpen = variant === 'strip' && Boolean(profileId && onChangeProfile);

  useEffect(() => {
    if (!profileModalOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    profilePanelRef.current?.querySelector<HTMLInputElement>('input')?.focus();
    const onModalKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setProfileId(null);
        return;
      }
      if (event.key !== 'Tab') return;
      const controls = profilePanelRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled])',
      );
      const first = controls?.[0];
      const last = controls?.[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onModalKeyDown);
    return () => {
      document.removeEventListener('keydown', onModalKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [profileModalOpen]);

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
    if (variant === 'strip' && onChangeProfile) {
      const appearanceIndex = characters.length;
      setCreationTab('create');
      setCreationName('');
      setCreationAppearance('');
      setCreationFile(undefined);
      setCreationPreview('');
      setAutoGenerate(true);
      setCreationError('');
      setAvatarPreset(AVATAR_PRESETS[appearanceIndex % AVATAR_PRESETS.length]);
      setHairColor(HAIR_COLORS[appearanceIndex % HAIR_COLORS.length]);
      setClothingColor(CLOTHING_COLORS[appearanceIndex % CLOTHING_COLORS.length]);
      setStaging('auto');
      setLibraryId(libraryTables[0]?.id ?? '');
      setSelectedLibraryCharacterIds([]);
      setCreationModalOpen(true);
      requestAnimationFrame(() => creationNameRef.current?.focus());
      return;
    }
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
    if (editedProfile) {
      void onChangeProfile?.(editedProfile);
    } else {
      void onChangeProfile?.({ id: newCharacterId(), name: nextName, appearance: nextAppearance });
    }
    setProfileId(null);
  };

  const closeCreationModal = useCallback(() => {
    if (creationBusy) return;
    setCreationModalOpen(false);
    requestAnimationFrame(() => addButtonRef.current?.focus());
  }, [creationBusy]);

  const duplicateCreationName = Boolean(creationName.trim()) && (
    creationName.trim().toLowerCase() === 'narrator'
    || characters.some((character) => (
      character.name.trim().toLowerCase() === creationName.trim().toLowerCase()
    ))
  );

  const saveCreatedCharacter = async (generate = autoGenerate) => {
    const nextName = creationName.trim();
    if (!nextName || duplicateCreationName || creationBusy) return;
    const profile: ScriptCharacterProfile = {
      id: newCharacterId(),
      name: nextName,
      appearance: creationAppearance.trim() || `${avatarPreset} pixel avatar, hair ${hairColor}, clothing ${clothingColor}`,
      avatarPreset,
      hairColor,
      clothingColor,
      staging,
    };
    setCreationError('');
    setCreationBusy(true);
    try {
      if (onCreateCharacter) {
        await onCreateCharacter(profile, { generate: !creationFile && generate, file: creationFile });
      } else {
        await onChangeProfile?.(profile);
      }
      onSelect(nextName);
      setCreationModalOpen(false);
      requestAnimationFrame(() => addButtonRef.current?.focus());
    } catch (error) {
      setCreationError(error instanceof Error ? error.message : 'Failed to create character');
    } finally {
      setCreationBusy(false);
    }
  };

  const selectedLibrary = libraryTables.find((table) => table.id === libraryId)
    ?? libraryTables[0];
  const selectedLibraryCharacters = selectedLibrary?.characters.filter((character) => (
    selectedLibraryCharacterIds.includes(character.id)
  )) ?? [];

  useEffect(() => {
    if (!creationModalOpen) return undefined;
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeCreationModal();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [creationModalOpen, closeCreationModal]);

  const portraitLabel = (character: ScriptCharacterProfile) => (
    character.reference || character.scriptCharacterId || character.portraitUrl ? generateLabel.replace(/^Generate\b/, 'Regenerate') : generateLabel
  );

  const referenceBusy = (characterId: string) => (
    busyKey === characterId || busyKey === `reference-upload:${characterId}`
  );

  const profilePanel = profileId && onChangeProfile ? (
    <section
      ref={profilePanelRef}
      className={`${styles.panel} ${profileModalOpen ? styles.profileModal : ''}`}
      role="dialog"
      aria-modal={profileModalOpen || undefined}
      aria-label={editing ? `${editing.name} profile` : 'New character profile'}
    >
      <header>
        <div><span>Character profile</span><h2>{editing?.name || 'New character'}</h2></div>
        <button type="button" aria-label="Close character profile" onClick={() => setProfileId(null)}>×</button>
      </header>
      {editing ? (
        <div className={styles.portrait}>
          {editing.portraitUrl || characterPortraitUrl(editing, storyboardId, revision) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={editing.portraitUrl || characterPortraitUrl(editing, storyboardId, revision)}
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
                if (file) void onUploadReference(editing.id, file, editedProfile);
              }}
            />
          </label>
        ) : null}
        {editing && onGenerateReference ? (
          <button
            type="button"
            aria-label={busyKey === editing.id
              ? `${generateLabel.replace(/^Generate\b/, 'Generating')} for ${editing.name}`
              : `${portraitLabel(editing)} for ${editing.name}`}
            disabled={referenceBusy(editing.id)}
            onClick={() => void onGenerateReference(editing.id, editedProfile)}
          >
            {busyKey === editing.id ? 'Generating…' : portraitLabel(editing)}
          </button>
        ) : null}
      </div>
    </section>
  ) : null;

  return (
    <div className={`${styles.root} ${variant === 'strip' ? styles.stripRoot : ''}`}>
      {variant === 'strip' ? (
        <div className={styles.strip} aria-label="Character cast">
          {characters.map((character) => (
            <span key={character.id} className={styles.castEntry}>
              <button
                type="button"
                className={styles.castPill}
                aria-label={`Cast character ${character.name}`}
                aria-pressed={character.name === selectedName}
                onClick={() => choose(character.name)}
              >
                <ScriptPixelAvatar name={character.name} portraitUrl={character.portraitUrl || characterPortraitUrl(character, storyboardId, revision)}
                  avatarPreset={character.avatarPreset} hairColor={character.hairColor} clothingColor={character.clothingColor} />
                <strong>{character.name}</strong>
              </button>
              {onChangeProfile && (onGenerateReference || onUploadReference) ? (
                <button type="button" className={styles.editCast} aria-label={`Edit profile for ${character.name}`}
                  onClick={() => beginProfile(character)}>✎</button>
              ) : null}
            </span>
          ))}
          <button
            ref={addButtonRef}
            type="button"
            className={styles.addCharacter}
            aria-label={triggerLabel}
            aria-expanded={open || creationModalOpen}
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
                      {character && (character.portraitUrl || characterPortraitUrl(character, storyboardId, revision)) ? (
                        // Private media remains behind the authenticated Storyboard export route.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={character.portraitUrl || characterPortraitUrl(character, storyboardId, revision)}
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
                            onClick={() => void onGenerateReference(character.id, character)}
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

          {variant !== 'strip' ? profilePanel : null}
        </div>
      ) : null}

      {profileModalOpen ? createPortal(
        <div className={`${styles.root} ${styles.modalOverlay}`} role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setProfileId(null);
        }}>
          {profilePanel}
        </div>,
        document.body,
      ) : null}

      {creationModalOpen ? (
        <div className={styles.modalOverlay} role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeCreationModal();
        }}>
          <section className={styles.characterModal} role="dialog" aria-modal="true" aria-label="Add character">
            <header className={styles.modalHeader}>
              <h2>Add character</h2>
              <button type="button" aria-label="Close" onClick={closeCreationModal}>×</button>
            </header>
            <fieldset className={styles.modalBody} disabled={creationBusy}>
              <div className={styles.creationTabs} role="tablist" aria-label="Character source">
                <button
                  type="button"
                  role="tab"
                  aria-selected={creationTab === 'create'}
                  onClick={() => setCreationTab('create')}
                >Create</button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={creationTab === 'library'}
                  onClick={() => setCreationTab('library')}
                >Choose from Library</button>
              </div>

              {creationTab === 'create' ? (
                <div className={styles.createCharacterForm} role="tabpanel">
                  {characters.length ? (
                    <div className={styles.existingCharacters}>
                      <span>Characters already in this project</span>
                      <div>
                        {characters.map((character) => (
                          <button
                            type="button"
                            key={character.id}
                            onClick={() => {
                              onSelect(character.name);
                              closeCreationModal();
                            }}
                          >
                            <ScriptPixelAvatar
                              name={character.name}
                              avatarPreset={character.avatarPreset}
                              hairColor={character.hairColor}
                              clothingColor={character.clothingColor}
                              portraitUrl={character.portraitUrl || characterPortraitUrl(character, storyboardId, revision)}
                            />
                            <span>{character.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <label className={styles.fieldLabel}>
                    Name
                    <input
                      ref={creationNameRef}
                      maxLength={16}
                      value={creationName}
                      placeholder="Fisher"
                      aria-invalid={duplicateCreationName || undefined}
                      onChange={(event) => setCreationName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing) saveCreatedCharacter();
                      }}
                    />
                  </label>
                  {duplicateCreationName ? <p className={styles.duplicateError} role="alert">This character already exists.</p> : null}

                  <div className={styles.lookRow}>
                    <div className={styles.lookPreview}>
                      {creationPreview ? <Image unoptimized width={96} height={96} src={creationPreview} alt="Portrait preview" /> : <ScriptPixelAvatar
                        name={creationName || 'Character'}
                        avatarPreset={avatarPreset}
                        hairColor={hairColor}
                        clothingColor={clothingColor}
                        size="large"
                      />}
                    </div>
                    <div className={styles.lookPresets}>
                      <span>Appearance</span>
                      <div>
                        {AVATAR_PRESETS.map((preset, index) => (
                          <button
                            type="button"
                            key={preset}
                            aria-label={`Appearance ${index + 1}`}
                            aria-pressed={avatarPreset === preset}
                            onClick={() => setAvatarPreset(preset)}
                          >
                            <ScriptPixelAvatar
                              name={preset}
                              avatarPreset={preset}
                              hairColor={hairColor}
                              clothingColor={clothingColor}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {onCreateCharacter ? (
                    <div className={styles.portraitControls}>
                      <label className={styles.fieldLabel}>Appearance notes
                        <textarea value={creationAppearance} maxLength={500} rows={2} disabled={creationBusy}
                          placeholder="Describe the character for AI generation"
                          onChange={(event) => setCreationAppearance(event.target.value)} />
                      </label>
                      <div className={styles.panelActions}>
                        <label className={styles.upload}>
                          Upload portrait
                          <input className={styles.fileInput} type="file" aria-label="Upload portrait"
                            accept="image/png,image/jpeg,image/webp" disabled={creationBusy}
                            onChange={(event) => {
                              const file = event.currentTarget.files?.[0];
                              event.currentTarget.value = '';
                              if (!file) return;
                              if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size < 1 || file.size > 10 * 1024 * 1024) {
                                setCreationError('Choose a PNG, JPEG or WebP image up to 10 MiB.');
                                return;
                              }
                              setCreationError('');
                              setCreationFile(file);
                              const reader = new FileReader();
                              reader.onload = () => setCreationPreview(String(reader.result));
                              reader.readAsDataURL(file);
                            }} />
                        </label>
                        <button type="button" disabled={creationBusy || !creationName.trim() || duplicateCreationName || Boolean(creationFile)}
                          onClick={() => void saveCreatedCharacter(true)}>Generate portrait</button>
                        {creationFile ? <button type="button" disabled={creationBusy}
                          onClick={() => { setCreationFile(undefined); setCreationPreview(''); }}>Remove upload</button> : null}
                      </div>
                      <label className={styles.autoGenerate}>
                        <input type="checkbox" checked={autoGenerate} disabled={creationBusy || Boolean(creationFile)}
                          onChange={(event) => setAutoGenerate(event.target.checked)} />
                        Generate portrait automatically
                      </label>
                      <small>{creationFile ? `${creationFile.name} will be used instead of AI generation.` : 'AI generation uses project credits. Generate portrait saves and adds the character.'}</small>
                    </div>
                  ) : null}
                  {creationError ? <p className={styles.error} role="alert">{creationError}</p> : null}
                  {creationBusy ? <p role="status">{creationFile ? 'Uploading portrait…' : 'Creating character…'}</p> : null}

                  <span className={styles.controlLabel}>Hair</span>
                  <div className={styles.swatches}>
                    {HAIR_COLORS.map((color, index) => (
                      <button
                        type="button"
                        key={color}
                        aria-label={`Hair ${index + 1}`}
                        aria-pressed={hairColor === color}
                        style={{ backgroundColor: color }}
                        onClick={() => setHairColor(color)}
                      />
                    ))}
                  </div>

                  <span className={styles.controlLabel}>Clothing color</span>
                  <div className={styles.swatches}>
                    {CLOTHING_COLORS.map((color, index) => (
                      <button
                        type="button"
                        key={color}
                        aria-label={`Clothing ${index + 1}`}
                        aria-pressed={clothingColor === color}
                        style={{ backgroundColor: color }}
                        onClick={() => setClothingColor(color)}
                      />
                    ))}
                  </div>

                  <span className={styles.controlLabel}>Position in Storyboard</span>
                  <div className={styles.positionControl}>
                    {(['auto', 'left', 'right'] as const).map((position) => (
                      <button
                        type="button"
                        key={position}
                        aria-label={`Position ${position[0].toUpperCase()}${position.slice(1)}`}
                        aria-pressed={staging === position}
                        onClick={() => setStaging(position)}
                      >{position[0].toUpperCase() + position.slice(1)}</button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className={styles.libraryPanel} role="tabpanel">
                  {libraryTables.length && selectedLibrary ? (
                    <>
                      <label className={styles.fieldLabel}>
                        Table
                        <select value={selectedLibrary.id} onChange={(event) => {
                          setLibraryId(event.target.value);
                          setSelectedLibraryCharacterIds([]);
                        }}>
                          {libraryTables.map((table) => <option key={table.id} value={table.id}>{table.name}</option>)}
                        </select>
                      </label>
                      <div className={styles.libraryCharacterList}>
                        {selectedLibrary.characters.map((character) => {
                          const alreadyAdded = characters.some((item) => item.name === character.name);
                          return (
                            <label key={character.id}>
                              <input
                                type="checkbox"
                                value={character.id}
                                checked={alreadyAdded || selectedLibraryCharacterIds.includes(character.id)}
                                disabled={alreadyAdded}
                                onChange={(event) => setSelectedLibraryCharacterIds((current) => (
                                  event.target.checked
                                    ? [...current, character.id]
                                    : current.filter((id) => id !== character.id)
                                ))}
                              />
                              <ScriptPixelAvatar name={character.name} />
                              <span>{character.name}</span>
                              {alreadyAdded ? <small>Added</small> : null}
                            </label>
                          );
                        })}
                      </div>
                      <p>Names stay linked to their Library rows.</p>
                    </>
                  ) : <p className={styles.libraryEmpty}>No table with a Name column is available in this project.</p>}
                </div>
              )}
            </fieldset>
            <footer className={styles.modalFooter}>
              <button type="button" disabled={creationBusy} onClick={closeCreationModal}>Cancel</button>
              <button
                type="button"
                className={styles.modalPrimary}
                disabled={creationBusy || (creationTab === 'create'
                  ? !creationName.trim() || duplicateCreationName
                  : selectedLibraryCharacters.length === 0)}
                onClick={() => {
                  if (creationTab === 'create') {
                    saveCreatedCharacter();
                    return;
                  }
                  if (!selectedLibrary || !selectedLibraryCharacters.length) return;
                  void onImportCharacters?.(selectedLibraryCharacters, selectedLibrary.id);
                  onSelect(selectedLibraryCharacters[0].name);
                  closeCreationModal();
                }}
              >{creationTab === 'library' && selectedLibraryCharacters.length > 1
                  ? `Add ${selectedLibraryCharacters.length}`
                  : 'Add'}</button>
            </footer>
          </section>
        </div>
      ) : null}
    </div>
  );
}
