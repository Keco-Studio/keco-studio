'use client';

import { useCallback, useRef, useState } from 'react';
import { optionIndexes, type FlowRow } from '@/lib/script-system/flow-editing/model';
import type { FlowEdit } from '@/lib/script-system/flow-editing/edit';
import type {
  ScriptChoiceOption,
  ScriptConversationItem,
} from '@/lib/script-system/scriptConversationModel';
import type { useScriptDialogueEditor } from './useScriptDialogueEditor';

export type ScriptChoiceInsertOption = Omit<ScriptChoiceOption, 'index'>;

export type ConversationInsert =
  ({ kind: 'dialogue'; speaker: string; text: string }
  | { kind: 'narration'; text: string }
  | { kind: 'choice'; text: string; options?: ScriptChoiceInsertOption[] }
  | { kind: 'scene'; title: string })
  & { afterItemId?: string };

export type ConversationDraft =
  | { kind: 'dialogue'; speaker: string; action: string; text: string }
  | { kind: 'narration'; text: string }
  | { kind: 'scene'; title: string };

export type ScriptConversationEditor = {
  busy: boolean;
  canUndo: boolean;
  canRedo: boolean;
  error: string | null;
  retryable: boolean;
  flush(): Promise<boolean>;
  insert(input: ConversationInsert): Promise<boolean>;
  split(itemId: string, before: string, after: string): Promise<boolean>;
  save(itemId: string, values: ConversationDraft): Promise<boolean>;
  saveChoice(rowId: string, option: ScriptChoiceOption): Promise<boolean>;
  remove(itemId: string): Promise<boolean>;
  convert(itemId: string, kind: 'dialogue' | 'narration', speaker?: string): Promise<boolean>;
  move(itemId: string, direction: -1 | 1): Promise<boolean>;
  reorder(itemId: string, targetId: string): Promise<boolean>;
  changeSpeaker(itemId: string, speaker: string): Promise<boolean>;
  changeSpeakerSide(speaker: string, side: 'left' | 'right'): Promise<boolean>;
  undo(): Promise<boolean>;
  redo(): Promise<boolean>;
};

type DialogueEditor = Pick<ReturnType<typeof useScriptDialogueEditor>,
  | 'waitForIdle'
  | 'refreshAfterFlow'
  | 'insertAfterBlock'
  | 'insertSourceBlock'
  | 'rollbackSourceInsert'
  | 'saveSourceBlock'
  | 'deleteSourceBlock'
  | 'convertSourceBlock'
  | 'saveBlock'
  | 'deleteBlock'
  | 'reorderBlock'
  | 'changeBlockSpeaker'
  | 'changeSpeakerSide'
  | 'undo'
  | 'redo'
  | 'isBusy'
  | 'canUndo'
  | 'canRedo'
>;

type FlowSnapshot = {
  rows: FlowRow[];
  fingerprint: string;
  canEdit?: boolean;
  diagnostics?: unknown[];
};

function requestId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const value = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function sourceText(item: ScriptConversationItem): string | null {
  if (item.kind === 'scene') return item.title;
  if (item.kind === 'narration') return item.text;
  if (item.kind === 'dialogue') {
    return item.action.trim()
      ? `${item.speaker}（${item.action.trim()}）：${item.dialogue}`
      : `${item.speaker}：${item.dialogue}`;
  }
  return null;
}

function sourceFirstText(item: ScriptConversationItem): string | null {
  if (item.kind === 'dialogue') {
    return item.action.trim() || `${item.speaker}：${item.dialogue}`;
  }
  return sourceText(item);
}

function sourceLastText(item: ScriptConversationItem): string | null {
  if (item.kind === 'dialogue') return `${item.speaker}：${item.dialogue}`;
  return sourceText(item);
}

async function responsePayload(response: Response): Promise<{ error?: string }> {
  return response.json().catch(() => ({})) as Promise<{ error?: string }>;
}

export function useScriptConversationEditor(input: {
  projectId?: string;
  libraryId: string;
  items: ScriptConversationItem[];
  dialogueEditor: DialogueEditor;
}): ScriptConversationEditor {
  const { projectId, libraryId, items, dialogueEditor } = input;
  const locked = useRef(false);
  const pendingAppend = useRef<{ items: ScriptConversationItem[]; text: string } | null>(null);
  const persistedSceneTitles = useRef(new Map<string, string>());
  const [flowBusy, setFlowBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const endpoint = projectId
    ? `/api/script-flow/${encodeURIComponent(projectId)}/${encodeURIComponent(libraryId)}`
    : null;

  const fail = useCallback((message: string, canRetry = false) => {
    setError(message);
    setRetryable(canRetry);
    return false;
  }, []);

  const writeFlow = useCallback(async (
    buildEdit: (snapshot: FlowSnapshot) => FlowEdit | FlowEdit[],
  ): Promise<boolean> => {
    if (!endpoint || locked.current) return fail('Project context is required to edit choices.');
    locked.current = true;
    setFlowBusy(true);
    setError(null);
    setRetryable(false);
    try {
      if (!await dialogueEditor.waitForIdle()) {
        return fail('Save the current dialogue draft before editing choices.');
      }
      const latest = await fetch(endpoint);
      const snapshot = await latest.json().catch(() => ({})) as FlowSnapshot & { error?: string };
      if (!latest.ok) return fail(snapshot.error ?? 'Unable to load the latest Script flow.');
      if (snapshot.canEdit === false) return fail('Project edit access is required.');
      if (snapshot.diagnostics?.length) return fail('Resolve the current flow diagnostics before editing choices.');
      const edit = buildEdit(snapshot);
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedFingerprint: snapshot.fingerprint,
          requestId: requestId(),
          edits: Array.isArray(edit) ? edit : [edit],
        }),
      });
      const payload = await responsePayload(response);
      if (!response.ok) {
        return fail(
          payload.error ?? (response.status === 409
            ? 'The Script changed. Review the latest version and retry.'
            : 'Unable to save the choice.'),
          response.status === 409,
        );
      }
      await dialogueEditor.refreshAfterFlow();
      return true;
    } catch (cause) {
      return fail(cause instanceof Error ? cause.message : 'Unable to save the choice.');
    } finally {
      locked.current = false;
      setFlowBusy(false);
    }
  }, [dialogueEditor, endpoint, fail]);

  const saveChoice = useCallback((rowId: string, option: ScriptChoiceOption) => (
    writeFlow((snapshot) => {
      if (!option.text.trim()) {
        return { type: 'delete-option', rowId, optionIndex: option.index };
      }
      const target = option.targetLabel
        ? snapshot.rows.find((row) => String(row.values.Label ?? '').trim() === option.targetLabel)
        : undefined;
      if (option.targetLabel && !target) {
        throw new Error(`Choice target “${option.targetLabel}” is no longer available.`);
      }
      return {
        type: 'option',
        rowId,
        optionIndex: option.index,
        text: option.text,
        commands: option.commands,
        target: target ? { kind: 'row', rowId: target.id } : { kind: 'end' },
      };
    })
  ), [writeFlow]);

  const insert = useCallback(async (next: ConversationInsert) => {
    setError(null);
    setRetryable(false);
    const appendedText = !next.afterItemId && pendingAppend.current?.items === items
      ? pendingAppend.current.text : undefined;
    const anchorItem = next.afterItemId
      ? items.find((item) => item.id === next.afterItemId)
      : undefined;
    const sourceTail = [...items].reverse().find((item) => sourceText(item) !== null);
    const advancesTail = !next.afterItemId || (pendingAppend.current?.items !== items
      && Boolean(anchorItem && (anchorItem === sourceTail || anchorItem === items.at(-1))));
    const rememberAppend = (saved: boolean): boolean => {
      if (saved && advancesTail && next.kind !== 'choice') {
        pendingAppend.current = {
          items,
          text: next.kind === 'dialogue' ? `${next.speaker}：${next.text.trim()}`
            : next.kind === 'scene' ? next.title.trim() : next.text.trim(),
        };
      }
      return saved;
    };
    if (next.afterItemId && !anchorItem) return fail('The insertion row is no longer available.');
    const lastDialogue = anchorItem && (anchorItem.kind === 'dialogue' || anchorItem.kind === 'narration')
      ? anchorItem
      : [...items].reverse().find(
      (item) => item.kind === 'dialogue' || item.kind === 'narration',
    );
    if (next.kind === 'dialogue') {
      if (anchorItem?.kind === 'scene') {
        const nextText = items.slice(items.indexOf(anchorItem) + 1).map(sourceFirstText)
          .find((text): text is string => Boolean(text));
        return dialogueEditor.insertAfterBlock(null, next.speaker, { action: '', dialogue: next.text }, {
          afterRowId: anchorItem.rowIds[anchorItem.rowIds.length - 1],
          afterText: anchorItem.title,
          ...(nextText ? { beforeText: nextText } : {}),
        });
      }
      const draft = { action: '', dialogue: next.text };
      const saved = appendedText
        ? await dialogueEditor.insertAfterBlock(null, next.speaker, draft, { afterText: appendedText })
        : await dialogueEditor.insertAfterBlock(lastDialogue?.id ?? null, next.speaker, draft);
      return rememberAppend(saved);
    }
    if (next.kind === 'scene' || next.kind === 'narration') {
      const anchor = appendedText ?? (anchorItem
        ? sourceText(anchorItem)
        : [...items].reverse().map(sourceText).find((text): text is string => Boolean(text)));
      const text = next.kind === 'scene' ? next.title : next.text;
      const saved = await dialogueEditor.insertSourceBlock({
        kind: next.kind,
        text,
        ...(anchor ? { afterText: anchor } : {}),
      });
      return rememberAppend(saved) || fail(`Unable to save ${next.kind} insertion to the Script source.`);
    }
    const source = (anchorItem?.rowIds.length ? anchorItem : [...items].reverse().find(
      (item) => item.rowIds.length > 0,
    ))?.rowIds[0];
    if (!source) return fail('Add a Script row before adding a choice.');
    return writeFlow((snapshot) => {
      const row = snapshot.rows.find((candidate) => candidate.id === source);
      if (!row) throw new Error('The choice source row is no longer available.');
      const indexes = optionIndexes(row);
      const firstIndex = indexes.length ? Math.max(...indexes) + 1 : 0;
      if (next.options) {
        const options = next.options.filter((option) => option.text.trim());
        if (!options.length) throw new Error('Add at least one option before saving a branch.');
        return options.map((option, offset): FlowEdit => {
          const label = option.targetLabel?.trim();
          const target = label ? snapshot.rows.find((candidate) => String(candidate.values.Label ?? '').trim() === label) : undefined;
          if (label && !target) throw new Error(`Choice target “${label}” is no longer available.`);
          return {
            type: 'option', rowId: source, optionIndex: firstIndex + offset,
            text: option.text.trim(), commands: option.commands,
            target: target ? { kind: 'row', rowId: target.id } : { kind: 'end' },
          };
        });
      }
      return {
        type: 'option',
        rowId: source,
        optionIndex: firstIndex,
        text: next.text,
        target: { kind: 'end' },
      };
    });
  }, [dialogueEditor, fail, items, writeFlow]);

  const save = useCallback(async (itemId: string, values: ConversationDraft) => {
    const item = items.find((candidate) => candidate.id === itemId);
    if (!item) return fail('This conversation row is no longer available.');
    if (values.kind === 'dialogue' && item.kind === 'dialogue') {
      if (values.speaker !== item.speaker) {
        const changed = await dialogueEditor.changeBlockSpeaker(itemId, values.speaker);
        if (!changed) return false;
      }
      return dialogueEditor.saveBlock(itemId, {
        action: values.action,
        dialogue: values.text,
      });
    }
    if (values.kind === 'narration' && item.kind === 'narration') {
      return dialogueEditor.saveBlock(itemId, { action: '', dialogue: values.text });
    }
    if (values.kind === 'scene' && item.kind === 'scene') {
      const saved = await dialogueEditor.saveSourceBlock({
        blockId: item.id,
        previousText: persistedSceneTitles.current.get(item.id) ?? item.title,
        nextText: values.title,
      });
      if (saved) persistedSceneTitles.current.set(item.id, values.title);
      return saved;
    }
    return fail('This conversation row cannot be edited with the supplied values.');
  }, [dialogueEditor, fail, items]);

  const split = useCallback(async (itemId: string, before: string, after: string) => {
    const item = items.find((candidate) => candidate.id === itemId);
    if (!item || item.kind === 'choice') return fail('This conversation row cannot be split.');
    const sourceBlockId = requestId();
    const inserted = item.kind === 'dialogue'
      ? await dialogueEditor.insertAfterBlock(
        item.id,
        item.speaker,
        { action: '', dialogue: after },
        { sourceBlockId },
      )
      : await dialogueEditor.insertSourceBlock({
        kind: item.kind,
        text: after,
        afterText: sourceText(item)!,
        sourceBlockId,
      });
    if (!inserted) return false;

    const saved = item.kind === 'dialogue'
      ? await dialogueEditor.saveBlock(item.id, { action: item.action, dialogue: before })
      : item.kind === 'narration'
        ? await dialogueEditor.saveBlock(item.id, { action: '', dialogue: before })
        : await dialogueEditor.saveSourceBlock({
          blockId: item.id,
          previousText: item.title,
          nextText: before,
        });
    if (saved) return true;

    await dialogueEditor.rollbackSourceInsert({
      blockId: sourceBlockId,
      sourceText: item.kind === 'dialogue'
        ? `${item.speaker}：${after}`
        : item.kind === 'scene' ? `**${after}**` : `*${after}*`,
      synchronizeOriginScript: item.kind !== 'narration',
    });
    return false;
  }, [dialogueEditor, fail, items]);

  const remove = useCallback(async (itemId: string) => {
    const item = items.find((candidate) => candidate.id === itemId);
    if (!item) return false;
    if (item.kind === 'dialogue' || item.kind === 'narration') {
      return dialogueEditor.deleteBlock(item.id);
    }
    if (item.kind === 'scene') {
      const itemIndex = items.findIndex((candidate) => candidate.id === itemId);
      const afterText = items.slice(0, itemIndex).reverse()
        .map(sourceLastText)
        .find((text): text is string => Boolean(text));
      const beforeText = items.slice(itemIndex + 1)
        .map(sourceFirstText)
        .find((text): text is string => Boolean(text));
      const removed = await dialogueEditor.deleteSourceBlock({
        blockId: item.id,
        sourceText: persistedSceneTitles.current.get(item.id) ?? item.title,
        ...(afterText ? { afterText } : {}),
        ...(beforeText ? { beforeText } : {}),
      });
      if (removed) persistedSceneTitles.current.delete(item.id);
      return removed;
    }
    return fail('Remove scene and choice rows with their production-specific controls.');
  }, [dialogueEditor, fail, items]);

  const convert = useCallback(async (
    itemId: string,
    kind: 'dialogue' | 'narration',
    speaker?: string,
  ) => {
    const item = items.find((candidate) => candidate.id === itemId);
    if (!item || (item.kind !== 'dialogue' && item.kind !== 'narration')) {
      return fail('Only dialogue and narration rows can be converted.');
    }
    if (item.kind === kind) return true;
    if (kind === 'dialogue' && !speaker?.trim()) {
      return fail('Choose a speaker before converting narration to dialogue.');
    }
    const pairedCueBlockId = item.kind === 'dialogue' && item.action.trim()
      ? item.rowIds.find((rowId) => rowId !== item.id)
      : undefined;
    return dialogueEditor.convertSourceBlock({
      blockId: item.id,
      previousText: sourceText(item)!,
      text: item.kind === 'dialogue' ? item.dialogue : item.text,
      previousKind: item.kind,
      nextKind: kind,
      ...(item.kind === 'dialogue' ? {
        previousSpeaker: item.speaker,
        previousSpeechType: item.speechType,
      } : {}),
      ...(kind === 'dialogue' ? { nextSpeaker: speaker!.trim() } : {}),
      ...(item.kind === 'dialogue' && pairedCueBlockId ? {
        pairedCueBlockId,
        pairedCueText: item.action.trim(),
        pairedSpeechText: `${item.speaker}：${item.dialogue}`,
      } : {}),
    });
  }, [dialogueEditor, fail, items]);

  const move = useCallback(async (itemId: string, direction: -1 | 1) => {
    const movable = items.filter((item) => item.kind === 'dialogue' || item.kind === 'narration');
    const fromIndex = movable.findIndex((item) => item.id === itemId);
    if (fromIndex < 0) return fail('Only dialogue and narration rows can be moved here.');
    const toIndex = Math.max(0, Math.min(movable.length - 1, fromIndex + direction));
    return dialogueEditor.reorderBlock(fromIndex, toIndex);
  }, [dialogueEditor, fail, items]);

  const reorder = useCallback(async (itemId: string, targetId: string) => {
    const movable = items.filter((item) => item.kind === 'dialogue' || item.kind === 'narration');
    const fromIndex = movable.findIndex((item) => item.id === itemId);
    const toIndex = movable.findIndex((item) => item.id === targetId);
    if (fromIndex < 0 || toIndex < 0) return false;
    if (fromIndex === toIndex) return true;
    return dialogueEditor.reorderBlock(fromIndex, toIndex);
  }, [dialogueEditor, items]);

  return {
    busy: flowBusy || dialogueEditor.isBusy,
    canUndo: !flowBusy && dialogueEditor.canUndo,
    canRedo: !flowBusy && dialogueEditor.canRedo,
    error,
    retryable,
    flush: dialogueEditor.waitForIdle,
    insert,
    split,
    save,
    saveChoice,
    remove,
    convert,
    move,
    reorder,
    changeSpeaker: (itemId, speaker) => dialogueEditor.changeBlockSpeaker(itemId, speaker),
    changeSpeakerSide: dialogueEditor.changeSpeakerSide,
    undo: dialogueEditor.undo,
    redo: dialogueEditor.redo,
  };
}
