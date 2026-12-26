'use client';

import {
  forwardRef,
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import {
  AlignLeftOutlined, ArrowDownOutlined, ArrowLeftOutlined, ArrowRightOutlined, ArrowUpOutlined,
  BorderOutlined, BranchesOutlined, DeleteOutlined, EllipsisOutlined, MessageOutlined,
  PlusOutlined, SmileOutlined, UserOutlined,
} from '@ant-design/icons';
import type { ScriptDialogueCharacter } from '@/lib/script-system/scriptDialogueBlocks';
import type {
  ScriptChoiceOption,
  ScriptConversationItem,
} from '@/lib/script-system/scriptConversationModel';
import { conversationItemForRowId } from '@/lib/script-system/scriptConversationModel';
import type {
  ConversationInsert,
  ScriptChoiceInsertOption,
  ScriptConversationEditor,
} from './useScriptConversationEditor';
import {
  ScriptCharacterPicker,
  ScriptPixelAvatar,
  type ScriptCharacterLibraryTable,
  type ScriptCharacterProfile,
  type ScriptCharacterPickerProps,
} from './ScriptCharacterPicker';
import { ScriptSortableConversationRow } from './ScriptSortableConversationRow';
import { ScriptInlineInsertRow } from './ScriptInlineInsertRow';
import styles from './ScriptDialogueView.module.css';

export type ScriptDialogueViewProps = {
  items: ScriptConversationItem[];
  characters: ScriptDialogueCharacter[];
  editor: ScriptConversationEditor;
  branchName?: string;
  onOpenCharacter?: (character: ScriptDialogueCharacter) => void;
  characterProfiles?: ScriptCharacterProfile[];
  onChangeCharacterProfile?: (character: ScriptCharacterProfile) => void | Promise<void>;
  onCreateCharacter?: ScriptCharacterPickerProps['onCreateCharacter'];
  onGenerateCharacterPortrait?: ScriptCharacterPickerProps['onGenerateReference'];
  onUploadCharacterPortrait?: ScriptCharacterPickerProps['onUploadReference'];
  characterPortraitBusy?: string;
  characterPortraitError?: string;
  libraryTables?: ScriptCharacterLibraryTable[];
  onImportCharacters?: (
    characters: ScriptCharacterLibraryTable['characters'],
    libraryId: string,
  ) => void | Promise<void>;
};

export type ScriptDialogueViewHandle = {
  flushDraft(): Promise<boolean>;
  focusSourceRow(rowId: string): boolean;
};

type ComposerKind = ConversationInsert['kind'];
type RowPanel =
  | { kind: 'action'; itemId: string; text: string }
  | { kind: 'insert'; itemId: string | null; blockKind: ComposerKind; text: string; speaker: string; options?: ScriptChoiceInsertOption[] };

const ACTION_PRESETS = ['Smiles', 'Angry', 'Surprised', 'Sad', 'Waves', 'Nods', 'Shakes head', 'Turns away', 'Steps closer', 'Leaves'];

function isComposition(event: KeyboardEvent<HTMLElement>): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

function itemText(item: ScriptConversationItem): string {
  if (item.kind === 'dialogue') return item.dialogue;
  if (item.kind === 'narration') return item.text;
  if (item.kind === 'scene') return item.title;
  return '';
}

function followingSpeaker(items: ScriptConversationItem[], names: string[], afterItemId?: string): string {
  const preceding = afterItemId ? items.slice(0, items.findIndex((item) => item.id === afterItemId) + 1) : items;
  let lastSpeaker: string | undefined;
  for (const item of [...preceding].reverse()) {
    if (item.kind !== 'dialogue' || item.speaker.toLowerCase() === 'narrator') continue;
    if (lastSpeaker === undefined) lastSpeaker = item.speaker;
    else if (item.speaker !== lastSpeaker) return item.speaker;
  }
  return names.find((name) => name !== lastSpeaker) ?? lastSpeaker ?? names[0] ?? '';
}

export const ScriptDialogueView = forwardRef<ScriptDialogueViewHandle, ScriptDialogueViewProps>(function ScriptDialogueView({
  items,
  characters,
  editor,
  branchName,
  onOpenCharacter,
  characterProfiles,
  onChangeCharacterProfile,
  onCreateCharacter,
  onGenerateCharacterPortrait,
  onUploadCharacterPortrait,
  characterPortraitBusy,
  characterPortraitError,
  libraryTables,
  onImportCharacters,
}: ScriptDialogueViewProps, ref) {
  const speakerNames = Array.from(new Set([
    ...characters.map((character) => character.name),
    ...(characterProfiles ?? []).map((profile) => profile.name),
  ])).filter((name) => name.toLowerCase() !== 'narrator');
  const defaultSpeaker = followingSpeaker(items, speakerNames);
  const [selectedSpeaker, setSpeaker] = useState<string | null>(null);
  const speaker = selectedSpeaker ?? defaultSpeaker;
  const [composerText, setComposerText] = useState('');
  const [speakerMenu, setSpeakerMenu] = useState(false);
  const [addMenu, setAddMenu] = useState(false);
  const [addMenuPending, setAddMenuPending] = useState(false);
  const addMenuRequest = useRef(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [speakerPickerFor, setSpeakerPickerFor] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [localText, setLocalText] = useState<Record<string, string>>({});
  const [localActions, setLocalActions] = useState<Record<string, string>>({});
  const [overrideSources, setOverrideSources] = useState(items);
  if (overrideSources !== items) {
    setOverrideSources(items);
    const unchangedText = Object.fromEntries(Object.entries(localText).filter(([itemId]) => {
      const previous = overrideSources.find((item) => item.id === itemId);
      const current = items.find((item) => item.id === itemId);
      return previous && current && itemText(previous) === itemText(current);
    }));
    const unchangedActions = Object.fromEntries(Object.entries(localActions).filter(([itemId]) => {
      const previous = overrideSources.find((item) => item.id === itemId);
      const current = items.find((item) => item.id === itemId);
      return previous?.kind === 'dialogue' && current?.kind === 'dialogue' && previous.action === current.action;
    }));
    if (Object.keys(unchangedText).length !== Object.keys(localText).length) setLocalText(unchangedText);
    if (Object.keys(unchangedActions).length !== Object.keys(localActions).length) setLocalActions(unchangedActions);
  }
  const [rowPanel, setRowPanel] = useState<RowPanel | null>(null);
  const [panelSaving, setPanelSaving] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);
  const pendingInlineSave = useRef<{ itemId: string; text: string; promise: Promise<boolean> } | null>(null);
  const pendingPanelSave = useRef<Promise<boolean> | null>(null);
  const pendingComposerSave = useRef<Promise<boolean> | null>(null);
  const [newOptionFor, setNewOptionFor] = useState<string | null>(null);
  const [newOptionText, setNewOptionText] = useState('');
  const [newOptionTarget, setNewOptionTarget] = useState('');
  const pendingNewOptionSave = useRef<Promise<boolean> | null>(null);
  const [choiceDraft, setChoiceDraft] = useState<{
    itemId: string;
    rowId: string;
    index: number;
    originalText: string;
    text: string;
    targetLabel: string;
    commands: string;
  } | null>(null);
  const pendingChoiceSave = useRef<{ draft: NonNullable<typeof choiceDraft>; promise: Promise<boolean> } | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const editEntryRefs = useRef(new Map<string, HTMLButtonElement>());
  const itemRootRefs = useRef(new Map<string, HTMLElement>());
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sourceFlashId, setSourceFlashId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
  }, []);

  useEffect(() => {
    if (!addMenu && !addMenuPending) return;
    const dismiss = () => {
      addMenuRequest.current += 1;
      setAddMenu(false);
      setAddMenuPending(false);
    };
    const close = (event: PointerEvent) => {
      if (!addMenuRef.current?.contains(event.target as Node)) dismiss();
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      dismiss();
      if (addMenu) addButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    if (addMenu) addMenuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [addMenu, addMenuPending]);

  const characterByName = useMemo(
    () => new Map(characters.map((character) => [character.name, character])),
    [characters],
  );
  const pickerCharacters = useMemo(
    () => {
      const profiles = new Map((characterProfiles ?? []).map((profile) => [profile.name, profile]));
      const fromRows = characters
        .filter((character) => character.name.trim().toLowerCase() !== 'narrator')
        .map((character) => profiles.get(character.name) ?? ({
          id: character.name,
          name: character.name,
          appearance: '',
        }));
      const rowNames = new Set(fromRows.map((character) => character.name));
      return [
        ...fromRows,
        ...(characterProfiles ?? []).filter((profile) => !rowNames.has(profile.name)),
      ];
    },
    [characterProfiles, characters],
  );
  const movable = useMemo(
    () => items.filter((item) => item.kind === 'dialogue' || item.kind === 'narration'),
    [items],
  );
  const editable = useMemo(
    () => items.filter((item) => item.kind !== 'choice'),
    [items],
  );

  const submitComposer = (flushRows = true): Promise<boolean> => {
    if (pendingComposerSave.current) return pendingComposerSave.current;
    const text = composerText.trim();
    if (!text || editor.busy || panelSaving) return Promise.resolve(!text);
    const promise = (async () => {
      if (flushRows && !await flushRowDrafts()) return false;
      const input: ConversationInsert = speaker.toLowerCase() === 'narrator'
        ? { kind: 'narration', text }
        : { kind: 'dialogue', speaker, text };
      if (await editor.insert(input)) {
        setComposerText((current) => current.trim() === text ? '' : current);
        setSpeaker(null);
        return true;
      }
      return false;
    })().finally(() => {
      pendingComposerSave.current = null;
    });
    pendingComposerSave.current = promise;
    return promise;
  };

  const composerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isComposition(event)) return;
    if (event.key === 'Backspace' && !composerText) {
      const previous = editable.at(-1);
      if (previous) {
        event.preventDefault();
        beginEditing(previous, localText[previous.id] ?? itemText(previous));
      }
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    void submitComposer();
  };

  const saveInline = (
    item: ScriptConversationItem,
    text = editingText,
  ): Promise<boolean> => {
    const pending = pendingInlineSave.current;
    if (pending?.itemId === item.id && pending.text === text) return pending.promise;
    if (pending) return pending.promise.then((saved) => saved ? saveInline(item, text) : false);
    const promise = (async () => {
      const saved = item.kind === 'dialogue'
        ? await editor.save(item.id, {
          kind: 'dialogue',
          speaker: item.speaker,
          action: localActions[item.id] ?? item.action,
          text,
        })
        : item.kind === 'narration'
          ? await editor.save(item.id, { kind: 'narration', text })
          : item.kind === 'scene'
            ? await editor.save(item.id, { kind: 'scene', title: text })
            : false;
      if (saved) {
        setLocalText((current) => ({ ...current, [item.id]: text }));
        setEditingId((current) => current === item.id ? null : current);
      }
      return saved;
    })().finally(() => {
      if (pendingInlineSave.current?.promise === promise) pendingInlineSave.current = null;
    });
    pendingInlineSave.current = { itemId: item.id, text, promise };
    return promise;
  };

  const saveRowPanel = (panel = rowPanel): Promise<boolean> => {
    if (pendingPanelSave.current) return pendingPanelSave.current;
    if (!panel) return Promise.resolve(true);
    const item = items.find((candidate) => candidate.id === panel.itemId);
    if (panel.itemId !== null && !item) return Promise.resolve(false);
    if (panel.kind === 'insert' && !panel.text.trim()) return Promise.resolve(false);
    setRowError(null);
    setPanelSaving(true);
    const promise = (async () => {
      const position = item ? { afterItemId: item.id } : {};
      const saved = panel.kind === 'action' && item?.kind === 'dialogue'
        ? await editor.save(item.id, {
          kind: 'dialogue', speaker: item.speaker, action: panel.text.trim(),
          text: localText[item.id] ?? item.dialogue,
        })
        : panel.kind === 'insert'
          ? await editor.insert(panel.blockKind === 'dialogue'
            ? { kind: 'dialogue', speaker: panel.speaker, text: panel.text.trim(), ...position }
            : panel.blockKind === 'scene'
              ? { kind: 'scene', title: panel.text.trim(), ...position }
              : panel.blockKind === 'choice'
                ? { kind: 'choice', text: panel.text.trim(), options: panel.options, ...position }
              : { kind: panel.blockKind, text: panel.text.trim(), ...position })
          : false;
      if (saved) {
        if (panel.kind === 'action' && item) {
          setLocalActions((current) => ({ ...current, [item.id]: panel.text.trim() }));
        }
        setRowPanel((current) => current === panel ? null : current);
      } else if (panel.kind === 'insert') {
        setRowError('Unable to insert this row. Your draft is kept; try again.');
      }
      return saved;
    })().finally(() => {
      pendingPanelSave.current = null;
      setPanelSaving(false);
    });
    pendingPanelSave.current = promise;
    return promise;
  };

  const flushRowDrafts = async (): Promise<boolean> => {
    const pending = pendingInlineSave.current;
    if (pending && !await pending.promise) return false;
    if (editingId && (!pending || pending.itemId !== editingId || pending.text !== editingText)) {
      const item = items.find((candidate) => candidate.id === editingId);
      if (item && !await saveInline(item)) return false;
    }
    if (rowPanel?.kind === 'insert' && !rowPanel.text.trim()) {
      setRowPanel(null);
      return true;
    }
    return rowPanel ? saveRowPanel() : true;
  };

  const runRowOperation = async (operation: () => void | Promise<unknown>) => {
    if (editor.busy || panelSaving) return;
    if (!editingId && !rowPanel && !pendingInlineSave.current) await operation();
    else if (await flushRowDrafts()) await operation();
  };

  const openRowPanel = (panel: RowPanel) => {
    if (editor.busy || panelSaving) return;
    const next = panel.kind === 'insert' && panel.blockKind === 'choice' ? {
      ...panel, text: 'Option A', options: [
        { text: 'Option A', targetLabel: '', commands: '' },
        { text: 'Option B', targetLabel: '', commands: '' },
      ],
    } : panel;
    if (!editingId && !rowPanel && !pendingInlineSave.current) setRowPanel(next);
    else void runRowOperation(() => setRowPanel(next));
  };

  const changeRowSpeaker = async (itemId: string, nextSpeaker: string) => {
    setRowError(null);
    if (await editor.changeSpeaker(itemId, nextSpeaker)) setSpeakerPickerFor(null);
    else setRowError('Unable to change speaker. Choose a character and try again.');
  };

  const handleDragEnd = (event: DragEndEvent) => {
    if (!event.over || event.active.id === event.over.id) return;
    void runRowOperation(() => editor.reorder(String(event.active.id), String(event.over!.id)));
  };

  const focusAdjacentEntry = (itemId: string, direction: -1 | 1) => {
    const index = editable.findIndex((item) => item.id === itemId);
    const target = editable[index + direction];
    if (target) editEntryRefs.current.get(target.id)?.focus();
  };

  const beginEditing = (item: ScriptConversationItem, text: string) => {
    void runRowOperation(() => {
      setEditingId(item.id);
      setEditingText(text);
    });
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
          setRowPanel({
            kind: 'insert', itemId: item.id, blockKind: 'dialogue', text: '',
            speaker: followingSpeaker(items, speakerNames, item.id),
          });
        }
      })();
    }
  };

  const addChoiceOption = (
    item: Extract<ScriptConversationItem, { kind: 'choice' }>,
  ): Promise<boolean> => {
    if (pendingNewOptionSave.current) return pendingNewOptionSave.current;
    const text = newOptionText.trim();
    if (!text) return Promise.resolve(true);
    const nextIndex = item.options.length
      ? Math.max(...item.options.map((option) => option.index)) + 1
      : 0;
    const promise = (async () => {
      if (await editor.saveChoice(item.rowIds[0], {
        index: nextIndex, text, commands: '',
        ...(newOptionTarget.trim() ? { targetLabel: newOptionTarget.trim() } : {}),
      })) {
        setNewOptionFor(null);
        setNewOptionText('');
        setNewOptionTarget('');
        return true;
      }
      return false;
    })().finally(() => { pendingNewOptionSave.current = null; });
    pendingNewOptionSave.current = promise;
    return promise;
  };

  const saveChoiceDraft = (): Promise<boolean> => {
    if (!choiceDraft) return Promise.resolve(true);
    const draft = choiceDraft;
    if (pendingChoiceSave.current?.draft === draft) return pendingChoiceSave.current.promise;
    const previous = pendingChoiceSave.current?.promise;
    const promise = (async () => {
      if (previous && !await previous) return false;
      const saved = await editor.saveChoice(draft.rowId, {
        index: draft.index,
        text: draft.text,
        ...(draft.targetLabel.trim() ? { targetLabel: draft.targetLabel.trim() } : {}),
        commands: draft.commands,
      });
      if (saved) setChoiceDraft((current) => current === draft ? null : current);
      return saved;
    })().finally(() => {
      if (pendingChoiceSave.current?.promise === promise) pendingChoiceSave.current = null;
    });
    pendingChoiceSave.current = { draft, promise };
    return promise;
  };

  const chooseComposerKind = (kind: ComposerKind) => {
    setAddMenu(false);
    openRowPanel({
      kind: 'insert', itemId: null, blockKind: kind, text: '',
      speaker: speaker.toLowerCase() === 'narrator' ? defaultSpeaker : speaker,
    });
  };

  const toggleAddMenu = () => {
    const request = ++addMenuRequest.current;
    if (addMenu || addMenuPending) {
      setAddMenu(false);
      setAddMenuPending(false);
      return;
    }
    if (editor.busy && !pendingInlineSave.current && !pendingPanelSave.current) return;
    if (!editingId && !rowPanel && !pendingInlineSave.current && !pendingPanelSave.current) {
      setAddMenu(true);
    } else {
      setAddMenuPending(true);
      void flushRowDrafts().then((saved) => {
        if (request !== addMenuRequest.current) return;
        setAddMenuPending(false);
        if (saved) setAddMenu(true);
      });
    }
  };

  const renderRowActions = (item: Exclude<ScriptConversationItem, { kind: 'choice' }>) => {
    const label = item.kind === 'dialogue' ? `${item.speaker} dialogue` : item.kind;
    const index = movable.findIndex((candidate) => candidate.id === item.id);
    const panel = rowPanel?.kind === 'action' && rowPanel.itemId === item.id ? rowPanel : null;
    const openAction = item.kind === 'dialogue' ? () => openRowPanel({
      kind: 'action', itemId: item.id, text: localActions[item.id] ?? item.action,
    }) : undefined;
    return (
      <RowActions
        label={label}
        disabled={editor.busy || panelSaving}
        canMoveUp={index > 0}
        canMoveDown={index >= 0 && index < movable.length - 1}
        onMove={index >= 0 ? (direction) => void runRowOperation(() => editor.move(item.id, direction)) : undefined}
        onInsert={(kind) => openRowPanel({
          kind: 'insert', itemId: item.id, blockKind: kind, text: '',
          speaker: item.kind === 'dialogue' ? item.speaker : speaker,
        })}
        onDelete={() => void runRowOperation(() => editor.remove(item.id))}
        onConvert={item.kind === 'scene' ? undefined : () => void runRowOperation(() => (
          item.kind === 'dialogue' ? editor.convert(item.id, 'narration') : editor.convert(item.id, 'dialogue', speaker)
        ))}
        convertLabel={item.kind === 'dialogue' ? `Convert ${label} to narration` : 'Convert narration to dialogue'}
        onAction={openAction}
        onChangeSpeaker={item.kind === 'dialogue' ? () => void runRowOperation(() => setSpeakerPickerFor(item.id)) : undefined}
        onChangeSide={item.kind === 'dialogue' ? (side) => void runRowOperation(() => editor.changeSpeakerSide(item.speaker, side)) : undefined}
        onOpenProfile={item.kind === 'dialogue' && onOpenCharacter ? () => {
          const character = characterByName.get(item.speaker);
          if (character) void runRowOperation(() => onOpenCharacter(character));
        } : undefined}
        panel={panel ? (
          <div className={styles.rowPanel} role="dialog" aria-label={panel.kind === 'action' ? `Action for ${label}` : `Insert below ${label}`}>
              <div className={styles.actionBody}>
                <strong>Action or expression</strong>
                <div className={styles.actionPresets}>
                  {ACTION_PRESETS.map((action) => (
                    <button key={action} type="button" aria-pressed={panel.text === action} disabled={editor.busy || panelSaving} onClick={() => {
                      const next: RowPanel = { ...panel, text: action };
                      setRowPanel(next);
                      void saveRowPanel(next);
                    }}>{action}</button>
                  ))}
                </div>
                <label htmlFor={`action-${item.id}`}>Or write your own</label>
                <input
                  id={`action-${item.id}`}
                  autoFocus
                  aria-label="Action or expression"
                  placeholder="Or write your own action…"
                  value={panel.text}
                  disabled={editor.busy || panelSaving}
                  onChange={(event) => setRowPanel({ ...panel, text: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !isComposition(event)) {
                      event.preventDefault();
                      void saveRowPanel();
                    }
                  }}
                />
              </div>
            <div className={styles.panelButtons}>
              <button type="button" disabled={panelSaving} onClick={() => setRowPanel(null)}>Cancel</button>
              {panel.text ? <button type="button" disabled={editor.busy || panelSaving} onClick={() => {
                const next: RowPanel = { ...panel, text: '' };
                setRowPanel(next);
                void saveRowPanel(next);
              }}>Remove action</button> : null}
              <button type="button" disabled={editor.busy || panelSaving} onClick={() => void saveRowPanel()}>
                Save action
              </button>
            </div>
          </div>
        ) : undefined}
        onClosePanel={() => setRowPanel(null)}
      />
    );
  };

  const renderInsertDraft = (panel: Extract<RowPanel, { kind: 'insert' }>) => {
    const item = items.find((candidate) => candidate.id === panel.itemId);
    return <ScriptInlineInsertRow
          kind={panel.blockKind}
          label={item?.kind === 'dialogue' ? `${item.speaker} dialogue` : item?.kind ?? 'conversation'}
          text={panel.text}
          choiceOptions={panel.options}
          speaker={panel.speaker}
          characters={characters}
          characterProfiles={pickerCharacters}
          speakerNames={pickerCharacters.map((character) => character.name)}
          disabled={editor.busy || panelSaving}
          onChange={(text) => setRowPanel({ ...panel, text })}
          onChangeChoiceOptions={(options) => setRowPanel({ ...panel, options, text: options.find((option) => option.text.trim())?.text ?? '' })}
          onChangeSpeaker={(nextSpeaker) => setRowPanel({ ...panel, speaker: nextSpeaker })}
          onSave={() => void saveRowPanel(panel)}
          onCancel={() => {
            setRowPanel(null);
            setRowError(null);
            if (item) itemRootRefs.current.get(item.id)?.focus({ preventScroll: true });
            else composerRef.current?.focus();
          }}
        />;
  };

  const withInsertDraft = (item: ScriptConversationItem, content: ReactNode) => {
    const panel = rowPanel?.kind === 'insert' && rowPanel.itemId === item.id ? rowPanel : null;
    return (
      <Fragment key={item.id}>
        {content}
        {panel ? renderInsertDraft(panel) : null}
      </Fragment>
    );
  };

  useImperativeHandle(ref, () => ({
    async flushDraft() {
      if (!await flushRowDrafts()) return false;
      if (choiceDraft && !await saveChoiceDraft()) return false;
      if (newOptionFor && newOptionText.trim()) {
        const item = items.find((candidate): candidate is Extract<ScriptConversationItem, { kind: 'choice' }> => (
          candidate.kind === 'choice' && candidate.id === newOptionFor
        ));
        if (item && !await addChoiceOption(item)) return false;
      }
      return composerText.trim() ? submitComposer(false) : true;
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
        if (event.shiftKey) void runRowOperation(() => editor.redo());
        else void runRowOperation(() => editor.undo());
      }
    }}>
      <header className={styles.header}>
        <div className={styles.cast} aria-label="Characters">
          <ScriptCharacterPicker
            characters={pickerCharacters}
            selectedName={speaker}
            variant="strip"
            triggerLabel="Add or select character"
            onChangeProfile={onChangeCharacterProfile}
            onCreateCharacter={onCreateCharacter}
            onGenerateReference={onGenerateCharacterPortrait}
            onUploadReference={onUploadCharacterPortrait}
            busyKey={characterPortraitBusy}
            generationError={characterPortraitError}
            libraryTables={libraryTables}
            onImportCharacters={onImportCharacters}
            onSelect={(nextSpeaker) => {
              setSpeaker(nextSpeaker);
              const character = characterByName.get(nextSpeaker);
              if (character) onOpenCharacter?.(character);
            }}
          />
        </div>
        <div className={styles.historyActions}>
          <button type="button" aria-label="Undo" disabled={!editor.canUndo || editor.busy || panelSaving} onClick={() => void runRowOperation(() => editor.undo())}>↶</button>
          <button type="button" aria-label="Redo" disabled={!editor.canRedo || editor.busy || panelSaving} onClick={() => void runRowOperation(() => editor.redo())}>↷</button>
        </div>
      </header>

      <main className={styles.canvas}>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={movable.map((item) => item.id)} strategy={verticalListSortingStrategy}>
        <div className={styles.conversation}>
          {branchName ? <p className={styles.branchName} data-testid="script-branch-name">{branchName}</p> : null}
          {items.length === 0 && rowPanel?.kind !== 'insert' ? (
            <div className={styles.emptyState}>
              <p>No conversation yet.</p>
              <span>Write the first line below.</span>
            </div>
          ) : null}
          {items.map((item) => {
            if (item.kind === 'scene') {
              const displayText = localText[item.id] ?? item.title;
              const isEditing = editingId === item.id;
              return withInsertDraft(item, (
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
                  {renderRowActions(item)}
                </section>
              ));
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
                    {item.options.map((option) => {
                      const active = choiceDraft?.itemId === item.id && choiceDraft.index === option.index;
                      const draft = active ? choiceDraft : {
                        itemId: item.id, rowId: item.rowIds[0], index: option.index,
                        originalText: option.text, text: option.text,
                        targetLabel: option.targetLabel ?? '', commands: option.commands,
                      };
                      return <div key={option.index} className={styles.choiceOption} data-choice-option-card="true"
                        onBlur={(event) => {
                          if (active && !event.currentTarget.contains(event.relatedTarget)) void saveChoiceDraft();
                        }}
                        onKeyDown={(event) => {
                          if (isComposition(event)) return;
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            void saveChoiceDraft();
                          }
                          if (event.key === 'Escape') {
                            event.preventDefault();
                            setChoiceDraft(null);
                          }
                        }}>
                        <input aria-label={`Edit option ${option.text}`} placeholder="Option" value={draft.text} disabled={editor.busy}
                          onChange={(event) => setChoiceDraft({ ...draft, text: event.target.value })} />
                        <input aria-label={`Destination for ${option.text}`} placeholder="What happens next"
                          title="Destination scene label; leave empty to end the conversation"
                          value={draft.targetLabel} disabled={editor.busy}
                          onChange={(event) => setChoiceDraft({ ...draft, targetLabel: event.target.value })} />
                        <button type="button" className={styles.choiceRemove} aria-label={`Remove option ${option.text}`}
                          disabled={editor.busy} onClick={() => void editor.saveChoice(item.rowIds[0], { ...option, text: '' })}>×</button>
                      </div>;
                    })}
                    {newOptionFor === item.id ? (
                      <div className={styles.choiceOption} data-choice-option-card="true"
                        onBlur={(event) => {
                          if (!event.currentTarget.contains(event.relatedTarget) && newOptionText.trim()) void addChoiceOption(item);
                        }}
                        onKeyDown={(event) => {
                          if (isComposition(event)) return;
                          if (event.key === 'Escape') {
                            event.preventDefault();
                            setNewOptionFor(null);
                            setNewOptionText('');
                            setNewOptionTarget('');
                          }
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            void addChoiceOption(item);
                          }
                        }}>
                      <input
                        autoFocus
                        aria-label="New option"
                        placeholder="Option"
                        disabled={editor.busy}
                        value={newOptionText}
                        onChange={(event) => setNewOptionText(event.target.value)}
                      />
                      <input aria-label="Destination for new option" placeholder="What happens next"
                        title="Destination scene label; leave empty to end the conversation"
                        value={newOptionTarget} disabled={editor.busy} onChange={(event) => setNewOptionTarget(event.target.value)} />
                      </div>
                    ) : null}
                    <button
                      type="button"
                      className={styles.addOption}
                      aria-label="Add option"
                      disabled={editor.busy}
                      onClick={() => {
                        setNewOptionFor(item.id);
                        setNewOptionText('');
                        setNewOptionTarget('');
                      }}
                    >+ Add option</button>
                  </div>
                </section>
              );
            }

            const displayText = localText[item.id] ?? itemText(item);
            const isEditing = editingId === item.id;
            const label = item.kind === 'dialogue' ? `${item.speaker} dialogue` : 'narration';
            if (item.kind === 'narration') {
              return withInsertDraft(item, (
                <ScriptSortableConversationRow
                  key={item.id}
                  itemId={item.id}
                  label={label}
                  disabled={editor.busy || panelSaving}
                  rootRef={(node) => {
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
                  {renderRowActions(item)}
                </ScriptSortableConversationRow>
              ));
            }

            const profile = pickerCharacters.find((character) => character.name === item.speaker);
            return withInsertDraft(item, (
              <ScriptSortableConversationRow
                key={item.id}
                itemId={item.id}
                label={label}
                disabled={editor.busy || panelSaving}
                rootRef={(node) => {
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
                  aria-label={`Switch ${item.speaker} character`}
                  aria-expanded={speakerPickerFor === item.id}
                  disabled={editor.busy || panelSaving}
                  onClick={() => void runRowOperation(() => setSpeakerPickerFor(item.id))}
                >
                  <ScriptPixelAvatar name={item.speaker} portraitUrl={profile?.portraitUrl}
                    avatarPreset={profile?.avatarPreset} hairColor={profile?.hairColor} clothingColor={profile?.clothingColor} />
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
                          void changeRowSpeaker(item.id, event.target.value);
                        }}
                      >
                        {pickerCharacters.map((candidate) => (
                          <option key={candidate.name} value={candidate.name}>{candidate.name}</option>
                        ))}
                        {!profile ? <option value={item.speaker}>{item.speaker}</option> : null}
                      </select>
                    ) : (
                      <button
                        type="button"
                        className={styles.speakerName}
                        aria-label={`Change speaker for ${item.speaker} dialogue`}
                        disabled={editor.busy}
                        onClick={() => void runRowOperation(() => setSpeakerPickerFor(item.id))}
                      >{item.speaker}</button>
                    )}
                    {(localActions[item.id] ?? item.action) ? (
                      <button type="button" className={styles.actionChip} aria-label={`Edit action for ${label}`} disabled={editor.busy || panelSaving} onClick={() => openRowPanel({
                        kind: 'action', itemId: item.id, text: localActions[item.id] ?? item.action,
                      })}>{localActions[item.id] ?? item.action}</button>
                    ) : null}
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
                  {renderRowActions(item)}
                </div>
              </ScriptSortableConversationRow>
            ));
          })}
          {rowPanel?.kind === 'insert' && rowPanel.itemId === null ? renderInsertDraft(rowPanel) : null}
        </div>
        </SortableContext>
        </DndContext>
      </main>

      <footer className={styles.composerShell}>
        {editor.error || rowError ? (
          <p className={styles.error} role="alert">
            {editor.error ?? rowError}{editor.retryable ? ' Review the latest Script and try again.' : ''}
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
          </div>
          <textarea
            ref={composerRef}
            aria-label="Write the next line"
            value={composerText}
            rows={1}
            placeholder={speaker.toLowerCase() === 'narrator' ? 'Add narration…' : 'Write the next line…'}
            disabled={editor.busy}
            onChange={(event) => {
              const value = event.target.value;
              setComposerText(value);
              setSpeakerMenu(value.startsWith('@') && !value.slice(1).includes('@'));
            }}
            onKeyDown={composerKeyDown}
          />
          <div ref={addMenuRef} className={styles.addWrap} onKeyDown={(event) => {
            if (!addMenu) return;
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setAddMenu(false);
              addButtonRef.current?.focus();
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const buttons = Array.from(addMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
              const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
              buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
            }
          }}>
            <button ref={addButtonRef} type="button" aria-label="Add block" aria-haspopup="menu" aria-expanded={addMenu} aria-busy={panelSaving} disabled={editor.busy && !panelSaving && !editingId} onClick={toggleAddMenu}><PlusOutlined aria-hidden /></button>
            {addMenu ? (
              <div className={`${styles.popover} ${styles.addMenu}`} role="menu" aria-label="Add block type">
                {(['dialogue', 'narration', 'choice', 'scene'] as const).map((kind) => (
                  <button key={kind} type="button" role="menuitem" onClick={() => chooseComposerKind(kind)}>
                    {kind === 'dialogue' ? <MessageOutlined aria-hidden /> : kind === 'narration' ? <AlignLeftOutlined aria-hidden /> : kind === 'choice' ? <BranchesOutlined aria-hidden /> : <BorderOutlined aria-hidden />}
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
  onAction,
  onChangeSpeaker,
  onChangeSide,
  onOpenProfile,
  panel,
  onClosePanel,
}: {
  label: string;
  disabled: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove?: (direction: -1 | 1) => void;
  onInsert: (kind: ComposerKind) => void;
  onDelete: () => void;
  onConvert?: () => void;
  convertLabel?: string;
  onAction?: () => void;
  onChangeSpeaker?: () => void;
  onChangeSide?: (side: 'left' | 'right') => void;
  onOpenProfile?: () => void;
  panel?: ReactNode;
  onClosePanel: () => void;
}) {
  const [menu, setMenu] = useState<'more' | 'insert' | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const insertRef = useRef<HTMLButtonElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!menu && !panel) return;
    const position = () => {
      const popup = rootRef.current?.querySelector<HTMLElement>('[role="menu"], [role="dialog"]');
      const anchor = menu === 'insert' ? insertRef.current : panel ? actionRef.current ?? moreRef.current : moreRef.current;
      if (!popup || !anchor) return;
      const bounds = anchor.getBoundingClientRect();
      const width = popup.offsetWidth;
      const height = popup.offsetHeight;
      const preferredLeft = menu === 'insert' ? bounds.left - 60 : panel ? bounds.left : bounds.right - width;
      popup.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, preferredLeft))}px`;
      popup.style.top = `${Math.max(8, bounds.bottom + 6 + height <= window.innerHeight - 8
        ? bounds.bottom + 6 : bounds.top - height - 6)}px`;
    };
    position();
    window.addEventListener('resize', position);
    document.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      document.removeEventListener('scroll', position, true);
    };
  }, [menu, panel]);

  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenu(null);
    };
    document.addEventListener('pointerdown', close);
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
    return () => document.removeEventListener('pointerdown', close);
  }, [menu]);

  const select = (operation: () => void) => {
    setMenu(null);
    operation();
  };

  return (
    <div ref={rootRef} className={styles.rowActions} aria-label={`${label} actions`} onKeyDown={(event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (panel) onClosePanel();
        else {
          (menu === 'insert' ? insertRef : moreRef).current?.focus();
          setMenu(null);
        }
      }
      if (menu && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        const buttons = Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
      }
    }}>
      <div className={styles.rowToolbar}>
        {onAction ? <button ref={actionRef} type="button" aria-label={`Action or expression for ${label}`} title="Action or expression" disabled={disabled} onClick={() => select(onAction)}><SmileOutlined aria-hidden /></button> : null}
        <button ref={moreRef} type="button" aria-label={`More actions for ${label}`} aria-haspopup="menu" aria-expanded={menu === 'more'} disabled={disabled} onClick={() => setMenu((current) => current === 'more' ? null : 'more')}><EllipsisOutlined aria-hidden /></button>
      </div>
      <button ref={insertRef} type="button" className={styles.insertBelow} aria-label={`Insert below ${label}`} aria-haspopup="menu" aria-expanded={menu === 'insert'} disabled={disabled} onClick={() => setMenu((current) => current === 'insert' ? null : 'insert')}><PlusOutlined aria-hidden /></button>
      {menu === 'more' ? (
        <div className={`${styles.popover} ${styles.rowMenu}`} role="menu" aria-label={`${label} row menu`}>
          {onAction ? <button type="button" role="menuitem" disabled={disabled} onClick={() => select(onAction)}><SmileOutlined aria-hidden />Action or expression</button> : null}
          {onChangeSpeaker ? <button type="button" role="menuitem" disabled={disabled} onClick={() => select(onChangeSpeaker)}><UserOutlined aria-hidden />Change speaker</button> : null}
          {onOpenProfile ? <button type="button" role="menuitem" disabled={disabled} onClick={() => select(onOpenProfile)}><UserOutlined aria-hidden />Character profile</button> : null}
          {onConvert && convertLabel ? <button type="button" role="menuitem" aria-label={convertLabel} disabled={disabled} onClick={() => select(onConvert)}><AlignLeftOutlined aria-hidden />{convertLabel.startsWith('Convert narration') ? 'Convert to dialogue' : 'Convert to narration'}</button> : null}
          <div className={styles.menuDivider} role="separator" />
          {onChangeSide ? (['left', 'right'] as const).map((side) => <button key={side} type="button" role="menuitem" disabled={disabled} onClick={() => select(() => onChangeSide(side))}>{side === 'left' ? <ArrowLeftOutlined aria-hidden /> : <ArrowRightOutlined aria-hidden />}Place speaker on {side}</button>) : null}
          {onMove ? <button type="button" role="menuitem" aria-label={`Move ${label} up`} disabled={disabled || !canMoveUp} onClick={() => select(() => onMove(-1))}><ArrowUpOutlined aria-hidden />Move up</button> : null}
          {onMove ? <button type="button" role="menuitem" aria-label={`Move ${label} down`} disabled={disabled || !canMoveDown} onClick={() => select(() => onMove(1))}><ArrowDownOutlined aria-hidden />Move down</button> : null}
          <button type="button" role="menuitem" disabled={disabled} onClick={() => setMenu('insert')}><PlusOutlined aria-hidden />Insert below</button>
          <div className={styles.menuDivider} role="separator" />
          <button type="button" className={styles.deleteMenuItem} role="menuitem" aria-label={`Delete ${label}`} disabled={disabled} onClick={() => select(onDelete)}><DeleteOutlined aria-hidden />Delete</button>
        </div>
      ) : null}
      {menu === 'insert' ? (
        <div className={`${styles.popover} ${styles.rowInsertMenu}`} role="menu" aria-label={`Insert below ${label}`}>
          {(['dialogue', 'narration', 'choice', 'scene'] as const).map((kind) => (
            <button key={kind} type="button" role="menuitem" disabled={disabled} onClick={() => select(() => onInsert(kind))}>
              {kind === 'dialogue' ? <MessageOutlined aria-hidden /> : kind === 'narration' ? <AlignLeftOutlined aria-hidden /> : kind === 'choice' ? <BranchesOutlined aria-hidden /> : <BorderOutlined aria-hidden />}
              {kind.charAt(0).toUpperCase() + kind.slice(1)}
            </button>
          ))}
        </div>
      ) : null}
      {panel}
    </div>
  );
}
