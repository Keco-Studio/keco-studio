'use client';

import {
  forwardRef,
  useEffect,
  useMemo,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type { ScriptDialogueCharacter } from '@/lib/script-system/scriptDialogueBlocks';
import type {
  ScriptChoiceOption,
  ScriptConversationItem,
} from '@/lib/script-system/scriptConversationModel';
import { conversationItemForRowId } from '@/lib/script-system/scriptConversationModel';
import type {
  ConversationInsert,
  ScriptConversationEditor,
} from './useScriptConversationEditor';
import { ScriptCharacterPicker, ScriptPixelAvatar } from './ScriptCharacterPicker';
import styles from './ScriptDialogueView.module.css';

export type ScriptDialogueViewProps = {
  items: ScriptConversationItem[];
  characters: ScriptDialogueCharacter[];
  editor: ScriptConversationEditor;
  branchName?: string;
  onOpenCharacter?: (character: ScriptDialogueCharacter) => void;
};

export type ScriptDialogueViewHandle = {
  flushDraft(): Promise<boolean>;
  focusSourceRow(rowId: string): boolean;
};

type ComposerKind = ConversationInsert['kind'];

function isComposition(event: KeyboardEvent<HTMLElement>): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

function itemText(item: ScriptConversationItem): string {
  if (item.kind === 'dialogue') return item.dialogue;
  if (item.kind === 'narration') return item.text;
  if (item.kind === 'scene') return item.title;
  return '';
}

function avatarTone(character?: ScriptDialogueCharacter): number | undefined {
  return character ? ['blue', 'orange', 'green', 'purple', 'pink', 'teal', 'gray'].indexOf(character.color) : undefined;
}

export const ScriptDialogueView = forwardRef<ScriptDialogueViewHandle, ScriptDialogueViewProps>(function ScriptDialogueView({
  items,
  characters,
  editor,
  branchName,
  onOpenCharacter,
}: ScriptDialogueViewProps, ref) {
  const defaultSpeaker = characters[0]?.name
    ?? items.find((item): item is Extract<ScriptConversationItem, { kind: 'dialogue' }> => (
      item.kind === 'dialogue'
    ))?.speaker
    ?? '';
  const [speaker, setSpeaker] = useState(defaultSpeaker);
  const [composerKind, setComposerKind] = useState<ComposerKind>('dialogue');
  const [composerText, setComposerText] = useState('');
  const [speakerMenu, setSpeakerMenu] = useState(false);
  const [addMenu, setAddMenu] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [speakerPickerFor, setSpeakerPickerFor] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [localText, setLocalText] = useState<Record<string, string>>({});
  const [newOptionFor, setNewOptionFor] = useState<string | null>(null);
  const [newOptionText, setNewOptionText] = useState('');
  const [insertAfterId, setInsertAfterId] = useState<string | null>(null);
  const [choiceDraft, setChoiceDraft] = useState<{
    itemId: string;
    rowId: string;
    index: number;
    originalText: string;
    text: string;
    targetLabel: string;
    commands: string;
  } | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const editEntryRefs = useRef(new Map<string, HTMLButtonElement>());
  const itemRootRefs = useRef(new Map<string, HTMLElement>());
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sourceFlashId, setSourceFlashId] = useState<string | null>(null);

  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
  }, []);

  const characterByName = useMemo(
    () => new Map(characters.map((character) => [character.name, character])),
    [characters],
  );
  const pickerCharacters = useMemo(
    () => characters
      .filter((character) => character.name.trim().toLowerCase() !== 'narrator')
      .map((character) => ({ id: character.name, name: character.name, appearance: '' })),
    [characters],
  );
  const movable = useMemo(
    () => items.filter((item) => item.kind === 'dialogue' || item.kind === 'narration'),
    [items],
  );
  const editable = useMemo(
    () => items.filter((item) => item.kind !== 'choice'),
    [items],
  );

  const submitComposer = async (): Promise<boolean> => {
    const text = composerText.trim();
    if (!text || editor.busy) return !text;
    const position = insertAfterId ? { afterItemId: insertAfterId } : {};
    const input: ConversationInsert = composerKind === 'dialogue'
      ? { kind: 'dialogue', speaker, text, ...position }
      : composerKind === 'scene'
        ? { kind: 'scene', title: text, ...position }
        : composerKind === 'choice'
          ? { kind: 'choice', text, ...position }
          : { kind: 'narration', text, ...position };
    if (await editor.insert(input)) {
      setComposerText('');
      setComposerKind('dialogue');
      setInsertAfterId(null);
      return true;
    }
    return false;
  };

  const composerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || isComposition(event)) return;
    event.preventDefault();
    void submitComposer();
  };

  const saveInline = async (
    item: ScriptConversationItem,
    text = editingText,
  ): Promise<boolean> => {
    const saved = item.kind === 'dialogue'
      ? await editor.save(item.id, {
        kind: 'dialogue',
        speaker: item.speaker,
        action: item.action,
        text,
      })
      : item.kind === 'narration'
        ? await editor.save(item.id, { kind: 'narration', text })
        : item.kind === 'scene'
          ? await editor.save(item.id, { kind: 'scene', title: text })
          : false;
    if (saved) {
      setLocalText((current) => ({ ...current, [item.id]: text }));
      setEditingId(null);
    }
    return saved;
  };

  const focusAdjacentEntry = (itemId: string, direction: -1 | 1) => {
    const index = editable.findIndex((item) => item.id === itemId);
    const target = editable[index + direction];
    if (target) editEntryRefs.current.get(target.id)?.focus();
  };

  const beginEditing = (item: ScriptConversationItem, text: string) => {
    setEditingId(item.id);
    setEditingText(text);
  };

  const inlineKeyDown = (
    event: KeyboardEvent<HTMLTextAreaElement>,
    item: ScriptConversationItem,
  ) => {
    if (isComposition(event)) return;
    if (event.key === 'Backspace' && !editingText) {
      event.preventDefault();
      void editor.remove(item.id).then((removed) => {
        if (removed) setEditingId(null);
      });
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      setEditingId(null);
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      const caret = event.currentTarget.selectionStart;
      const before = editingText.slice(0, caret).trimEnd();
      const after = editingText.slice(caret).trim();
      void (async () => {
        if (after) {
          if (!await editor.split(item.id, before || editingText, after)) return;
          setLocalText((current) => ({ ...current, [item.id]: before || editingText }));
          setEditingId(null);
        } else {
          if (!await saveInline(item, before || editingText)) return;
          setInsertAfterId(item.id);
          setComposerKind(item.kind === 'dialogue' ? 'dialogue' : item.kind);
          requestAnimationFrame(() => composerRef.current?.focus());
        }
      })();
    }
  };

  const addChoiceOption = async (
    item: Extract<ScriptConversationItem, { kind: 'choice' }>,
  ): Promise<boolean> => {
    const text = newOptionText.trim();
    if (!text) return true;
    const nextIndex = item.options.length
      ? Math.max(...item.options.map((option) => option.index)) + 1
      : 0;
    if (await editor.saveChoice(item.rowIds[0], { index: nextIndex, text, commands: '' })) {
      setNewOptionFor(null);
      setNewOptionText('');
      return true;
    }
    return false;
  };

  const saveChoiceDraft = async (): Promise<boolean> => {
    if (!choiceDraft) return true;
    const saved = await editor.saveChoice(choiceDraft.rowId, {
      index: choiceDraft.index,
      text: choiceDraft.text,
      ...(choiceDraft.targetLabel.trim() ? { targetLabel: choiceDraft.targetLabel.trim() } : {}),
      commands: choiceDraft.commands,
    });
    if (saved) setChoiceDraft(null);
    return saved;
  };

  const chooseComposerKind = (kind: ComposerKind) => {
    setComposerKind(kind);
    setAddMenu(false);
    requestAnimationFrame(() => composerRef.current?.focus());
  };

  useImperativeHandle(ref, () => ({
    async flushDraft() {
      if (editingId) {
        const item = items.find((candidate) => candidate.id === editingId);
        if (item && !await saveInline(item)) return false;
      }
      if (choiceDraft && !await saveChoiceDraft()) return false;
      if (newOptionFor && newOptionText.trim()) {
        const item = items.find((candidate): candidate is Extract<ScriptConversationItem, { kind: 'choice' }> => (
          candidate.kind === 'choice' && candidate.id === newOptionFor
        ));
        if (item && !await addChoiceOption(item)) return false;
      }
      return composerText.trim() ? submitComposer() : true;
    },
    focusSourceRow(rowId) {
      const item = conversationItemForRowId(items, rowId);
      if (!item) return false;
      const root = itemRootRefs.current.get(item.id);
      const focusTarget = editEntryRefs.current.get(item.id) ?? root;
      focusTarget?.focus({ preventScroll: true });
      root?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
      setSourceFlashId(item.id);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setSourceFlashId(null), 1800);
      return true;
    },
  }));

  return (
    <div className={styles.root} onKeyDown={(event) => {
      const target = event.target as Element;
      if (
        (event.ctrlKey || event.metaKey)
        && event.key.toLowerCase() === 'z'
        && !event.altKey
        && !target.closest('textarea,input,[contenteditable=true]')
      ) {
        event.preventDefault();
        if (event.shiftKey) void editor.redo();
        else void editor.undo();
      }
    }}>
      <header className={styles.header}>
        <div className={styles.cast} aria-label="Characters">
          <ScriptCharacterPicker
            characters={pickerCharacters}
            selectedName={speaker}
            variant="strip"
            triggerLabel="Add or select character"
            onSelect={(nextSpeaker) => {
              setSpeaker(nextSpeaker);
              const character = characterByName.get(nextSpeaker);
              if (character) onOpenCharacter?.(character);
            }}
          />
        </div>
        <div className={styles.historyActions}>
          <button type="button" aria-label="Undo" disabled={!editor.canUndo || editor.busy} onClick={() => void editor.undo()}>↶</button>
          <button type="button" aria-label="Redo" disabled={!editor.canRedo || editor.busy} onClick={() => void editor.redo()}>↷</button>
        </div>
      </header>

      <main className={styles.canvas}>
        <div className={styles.conversation}>
          {branchName ? <p className={styles.branchName} data-testid="script-branch-name">{branchName}</p> : null}
          {items.length === 0 ? (
            <div className={styles.emptyState}>
              <p>No conversation yet.</p>
              <span>Write the first line below.</span>
            </div>
          ) : null}
          {items.map((item) => {
            if (item.kind === 'scene') {
              const displayText = localText[item.id] ?? item.title;
              const isEditing = editingId === item.id;
              return (
                <section
                  key={item.id}
                  ref={(node) => {
                    if (node) itemRootRefs.current.set(item.id, node);
                    else itemRootRefs.current.delete(item.id);
                  }}
                  className={`${styles.sceneCard} ${sourceFlashId === item.id ? styles.sourceFlash : ''}`}
                  aria-label={`Scene ${displayText}`}
                  data-block-kind="scene"
                  data-presentation="divider"
                  data-source-row-ids={item.rowIds.join(' ')}
                  data-source-flash={sourceFlashId === item.id || undefined}
                  tabIndex={-1}
                >
                  {isEditing ? (
                    <textarea
                      autoFocus
                      aria-label="Edit scene"
                      value={editingText}
                      onChange={(event) => setEditingText(event.target.value)}
                      onKeyDown={(event) => inlineKeyDown(event, item)}
                      onBlur={() => void saveInline(item)}
                    />
                  ) : (
                    <button
                      type="button"
                      className={styles.sceneDisplay}
                      aria-label={`Edit scene ${displayText}`}
                      ref={(node) => {
                        if (node) editEntryRefs.current.set(item.id, node);
                        else editEntryRefs.current.delete(item.id);
                      }}
                      onClick={() => beginEditing(item, displayText)}
                      onDoubleClick={() => beginEditing(item, displayText)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') beginEditing(item, displayText);
                        if (event.key === 'ArrowUp') focusAdjacentEntry(item.id, -1);
                        if (event.key === 'ArrowDown') focusAdjacentEntry(item.id, 1);
                      }}
                    >
                      <h2>{displayText}</h2>
                    </button>
                  )}
                  <RowActions
                    label="scene"
                    disabled={editor.busy}
                    canMoveUp={false}
                    canMoveDown={false}
                    onInsert={() => {
                      setInsertAfterId(item.id);
                      setComposerKind('scene');
                      composerRef.current?.focus();
                    }}
                    onDelete={() => void editor.remove(item.id)}
                  />
                </section>
              );
            }
            if (item.kind === 'choice') {
              return (
                <section
                  key={item.id}
                  ref={(node) => {
                    if (node) itemRootRefs.current.set(item.id, node);
                    else itemRootRefs.current.delete(item.id);
                  }}
                  className={`${styles.choiceCard} ${sourceFlashId === item.id ? styles.sourceFlash : ''}`}
                  aria-label="Player choice"
                  data-source-row-ids={item.rowIds.join(' ')}
                  data-source-flash={sourceFlashId === item.id || undefined}
                  tabIndex={-1}
                >
                  <div className={styles.choiceOptions}>
                    {item.options.map((option) => (
                      <div key={option.index} className={styles.choiceOption} data-choice-option-card="true">
                        {choiceDraft?.itemId === item.id && choiceDraft.index === option.index ? (
                          <>
                            <input
                              autoFocus
                              aria-label={`Edit option ${choiceDraft.originalText}`}
                              value={choiceDraft.text}
                              onChange={(event) => setChoiceDraft((current) => (
                                current ? { ...current, text: event.target.value } : current
                              ))}
                            />
                            <input
                              aria-label={`Destination for ${choiceDraft.originalText}`}
                              value={choiceDraft.targetLabel}
                              onChange={(event) => setChoiceDraft((current) => (
                                current ? { ...current, targetLabel: event.target.value } : current
                              ))}
                            />
                            <button
                              type="button"
                              aria-label={`Save option ${choiceDraft.originalText}`}
                              onClick={() => void saveChoiceDraft()}
                            >Save</button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className={styles.choiceDisplay}
                              aria-label={`Edit option ${option.text}`}
                              disabled={editor.busy}
                              onClick={() => setChoiceDraft({
                                itemId: item.id,
                                rowId: item.rowIds[0],
                                index: option.index,
                                originalText: option.text,
                                text: option.text,
                                targetLabel: option.targetLabel ?? '',
                                commands: option.commands,
                              })}
                            >
                              <strong>{option.text}</strong>
                              {option.targetLabel ? <small>Enter “{option.targetLabel}”</small> : <small>End conversation</small>}
                            </button>
                            <button
                              type="button"
                              className={styles.choiceRemove}
                              aria-label={`Remove option ${option.text}`}
                              disabled={editor.busy}
                              onClick={() => void editor.saveChoice(item.rowIds[0], { ...option, text: '' })}
                            >×</button>
                          </>
                        )}
                      </div>
                    ))}
                    {newOptionFor === item.id ? (
                      <input
                        autoFocus
                        aria-label="New option"
                        value={newOptionText}
                        onChange={(event) => setNewOptionText(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') setNewOptionFor(null);
                          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                            event.preventDefault();
                            void addChoiceOption(item);
                          }
                        }}
                      />
                    ) : null}
                    <button
                      type="button"
                      className={styles.addOption}
                      aria-label="Add option"
                      onClick={() => setNewOptionFor(item.id)}
                    >+ Add option</button>
                  </div>
                </section>
              );
            }

            const index = movable.findIndex((candidate) => candidate.id === item.id);
            const displayText = localText[item.id] ?? itemText(item);
            const isEditing = editingId === item.id;
            const label = item.kind === 'dialogue' ? `${item.speaker} dialogue` : 'narration';
            if (item.kind === 'narration') {
              return (
                <section
                  key={item.id}
                  ref={(node) => {
                    if (node) itemRootRefs.current.set(item.id, node);
                    else itemRootRefs.current.delete(item.id);
                  }}
                  className={`${styles.narrationCard} ${sourceFlashId === item.id ? styles.sourceFlash : ''}`}
                  data-block-kind="narration"
                  data-source-row-ids={item.rowIds.join(' ')}
                  data-source-flash={sourceFlashId === item.id || undefined}
                  tabIndex={-1}
                >
                  {isEditing ? (
                    <textarea
                      autoFocus
                      aria-label="Edit narration"
                      value={editingText}
                      onChange={(event) => setEditingText(event.target.value)}
                      onKeyDown={(event) => inlineKeyDown(event, item)}
                      onBlur={() => void saveInline(item)}
                    />
                  ) : (
                    <button
                      type="button"
                      className={styles.narrationDisplay}
                      aria-label="Edit narration text"
                      ref={(node) => {
                        if (node) editEntryRefs.current.set(item.id, node);
                        else editEntryRefs.current.delete(item.id);
                      }}
                      onClick={() => beginEditing(item, displayText)}
                      onDoubleClick={() => beginEditing(item, displayText)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') beginEditing(item, displayText);
                        if (event.key === 'ArrowUp') focusAdjacentEntry(item.id, -1);
                        if (event.key === 'ArrowDown') focusAdjacentEntry(item.id, 1);
                      }}
                    ><p>{displayText}</p></button>
                  )}
                  <RowActions
                    label={label}
                    disabled={editor.busy}
                    canMoveUp={index > 0}
                    canMoveDown={index < movable.length - 1}
                    onMove={(direction) => void editor.move(item.id, direction)}
                    onInsert={() => {
                      setInsertAfterId(item.id);
                      setComposerKind('narration');
                      composerRef.current?.focus();
                    }}
                    onDelete={() => void editor.remove(item.id)}
                    onConvert={() => void editor.convert(item.id, 'dialogue', speaker)}
                    convertLabel="Convert narration to dialogue"
                  />
                </section>
              );
            }

            const character = characterByName.get(item.speaker);
            return (
              <section
                key={item.id}
                ref={(node) => {
                  if (node) itemRootRefs.current.set(item.id, node);
                  else itemRootRefs.current.delete(item.id);
                }}
                className={`${styles.dialogueRow} ${item.speechType === '1' ? styles.dialogueRight : ''} ${sourceFlashId === item.id ? styles.sourceFlash : ''}`}
                data-block-kind="dialogue"
                data-source-row-ids={item.rowIds.join(' ')}
                data-source-flash={sourceFlashId === item.id || undefined}
                tabIndex={-1}
              >
                <button
                  type="button"
                  className={styles.portrait}
                  aria-label={`Open ${item.speaker} character`}
                  onClick={() => character && onOpenCharacter?.(character)}
                >
                  <ScriptPixelAvatar name={item.speaker} tone={avatarTone(character)} />
                </button>
                <div className={styles.dialogueContent}>
                  <div className={styles.speakerLine}>
                    {speakerPickerFor === item.id ? (
                      <select
                        autoFocus
                        className={styles.speakerSelect}
                        aria-label={`Choose speaker for ${item.speaker} dialogue`}
                        defaultValue={item.speaker}
                        disabled={editor.busy}
                        onBlur={() => setSpeakerPickerFor(null)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') setSpeakerPickerFor(null);
                        }}
                        onChange={(event) => {
                          void editor.changeSpeaker(item.id, event.target.value);
                          setSpeakerPickerFor(null);
                        }}
                      >
                        {characters.map((candidate) => (
                          <option key={candidate.name} value={candidate.name}>{candidate.name}</option>
                        ))}
                        {!character ? <option value={item.speaker}>{item.speaker}</option> : null}
                      </select>
                    ) : (
                      <button
                        type="button"
                        className={styles.speakerName}
                        aria-label={`Change speaker for ${item.speaker} dialogue`}
                        disabled={editor.busy}
                        onClick={() => setSpeakerPickerFor(item.id)}
                      >{item.speaker}</button>
                    )}
                    {item.action ? <em>{item.action}</em> : null}
                  </div>
                  <div className={styles.bubble}>
                    {isEditing ? (
                      <textarea
                        autoFocus
                        aria-label={`Edit ${item.speaker} dialogue`}
                        value={editingText}
                        onChange={(event) => setEditingText(event.target.value)}
                        onKeyDown={(event) => inlineKeyDown(event, item)}
                        onBlur={() => void saveInline(item)}
                      />
                    ) : (
                      <button
                        type="button"
                        className={styles.dialogueDisplay}
                        aria-label={`Edit ${item.speaker} dialogue`}
                        ref={(node) => {
                          if (node) editEntryRefs.current.set(item.id, node);
                          else editEntryRefs.current.delete(item.id);
                        }}
                        onClick={() => beginEditing(item, displayText)}
                        onDoubleClick={() => beginEditing(item, displayText)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') beginEditing(item, displayText);
                          if (event.key === 'ArrowUp') focusAdjacentEntry(item.id, -1);
                          if (event.key === 'ArrowDown') focusAdjacentEntry(item.id, 1);
                        }}
                      ><p>{displayText}</p></button>
                    )}
                  </div>
                  <RowActions
                    label={label}
                    disabled={editor.busy}
                    canMoveUp={index > 0}
                    canMoveDown={index < movable.length - 1}
                    onMove={(direction) => void editor.move(item.id, direction)}
                    onInsert={() => {
                      setInsertAfterId(item.id);
                      setComposerKind('dialogue');
                      composerRef.current?.focus();
                    }}
                    onDelete={() => void editor.remove(item.id)}
                    onConvert={() => void editor.convert(item.id, 'narration')}
                    convertLabel={`Convert ${label} to narration`}
                  />
                </div>
              </section>
            );
          })}
        </div>
      </main>

      <footer className={styles.composerShell}>
        {editor.error ? (
          <p className={styles.error} role="alert">
            {editor.error}{editor.retryable ? ' Review the latest Script and try again.' : ''}
          </p>
        ) : null}
        <div className={styles.composer}>
          <div className={styles.composerMenus}>
            <ScriptCharacterPicker
              characters={pickerCharacters}
              selectedName={speaker}
              allowNarrator
              onSelect={(nextSpeaker) => {
                setSpeaker(nextSpeaker);
                setSpeakerMenu(false);
                setComposerText((value) => value.startsWith('@') ? '' : value);
                composerRef.current?.focus();
              }}
              open={speakerMenu}
              onOpenChange={setSpeakerMenu}
              listLabel="Choose speaker"
              triggerLabel={`Current speaker ${speaker || 'none'}`}
              placement="top"
            />
            {composerKind !== 'dialogue' ? (
              <button type="button" className={styles.kindBadge} onClick={() => setAddMenu((open) => !open)}>
                {composerKind}
              </button>
            ) : null}
          </div>
          <textarea
            ref={composerRef}
            aria-label="Write the next line"
            value={composerText}
            rows={1}
            placeholder={composerKind === 'dialogue' ? 'Write the next line…' : `Add ${composerKind}…`}
            disabled={editor.busy}
            onChange={(event) => {
              const value = event.target.value;
              setComposerText(value);
              setSpeakerMenu(value.startsWith('@') && !value.slice(1).includes('@'));
            }}
            onKeyDown={composerKeyDown}
          />
          <div className={styles.addWrap}>
            <button type="button" aria-label="Add block" onClick={() => setAddMenu((open) => !open)}>＋</button>
            {addMenu ? (
              <div className={`${styles.popover} ${styles.addMenu}`} role="menu" aria-label="Add block type">
                {(['dialogue', 'narration', 'choice', 'scene'] as const).map((kind) => (
                  <button key={kind} type="button" role="menuitem" onClick={() => chooseComposerKind(kind)}>
                    {kind.charAt(0).toUpperCase() + kind.slice(1)}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <button type="button" className={styles.sendButton} aria-label="Add line" disabled={!composerText.trim() || editor.busy} onClick={() => void submitComposer()}>↑</button>
        </div>
        <p className={styles.composerHint}>Enter to add · Shift+Enter for a new line · @ to change speaker</p>
      </footer>
    </div>
  );
});

function RowActions({
  label,
  disabled,
  canMoveUp,
  canMoveDown,
  onMove,
  onInsert,
  onDelete,
  onConvert,
  convertLabel,
}: {
  label: string;
  disabled: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove?: (direction: -1 | 1) => void;
  onInsert: () => void;
  onDelete: () => void;
  onConvert?: () => void;
  convertLabel?: string;
}) {
  return (
    <div className={styles.rowActions} aria-label={`${label} actions`}>
      {onMove ? <button type="button" aria-label={`Move ${label} up`} disabled={disabled || !canMoveUp} onClick={() => onMove(-1)}>↑</button> : null}
      {onMove ? <button type="button" aria-label={`Move ${label} down`} disabled={disabled || !canMoveDown} onClick={() => onMove(1)}>↓</button> : null}
      <button type="button" aria-label={`Insert below ${label}`} disabled={disabled} onClick={onInsert}>＋</button>
      {onConvert && convertLabel ? (
        <button type="button" aria-label={convertLabel} disabled={disabled} onClick={onConvert}>⇄</button>
      ) : null}
      <button type="button" aria-label={`Delete ${label}`} disabled={disabled} onClick={onDelete}>×</button>
    </div>
  );
}
