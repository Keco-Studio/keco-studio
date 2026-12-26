'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AssetRow } from '@/lib/types/libraryAssets';
import { queryKeys } from '@/lib/utils/queryKeys';
import { showErrorToast } from '@/lib/utils/toast';
import {
  buildScriptDialogueBlocks,
  listScriptDialogueCharacters,
  resolveSpeechTypeForSpeaker,
  sourceTextForDialogueBlock,
  type ScriptDialogueBlock,
  type ScriptDialogueCharacter,
} from '@/lib/script-system/scriptDialogueBlocks';
import {
  applyRowOrder,
  applyDialogueSpeakerUpdates,
  deleteDialogueBlock,
  ensureActionRowForBlock,
  ensureSpeechRowForBlock,
  insertDialogueThreadAfter,
  planDialogueSpeakerSideUpdates,
  reorderDialogueBlock,
  restoreDeletedDialogueBlock,
  rollbackDialogueSpeakerSide,
  updateDialogueBlockSpeaker,
  updateDialogueSpeakerSide,
  updateDialogueRowsContent,
  type DialogueSpeakerUpdate,
  type DeletedDialogueSnapshot,
  type ScriptDialogueFieldKeys,
} from '@/lib/script-system/scriptDialogueMutations';
import {
  applyInsertedDialogueRows,
  deleteScriptDialogueBlock,
  insertScriptDialogueBlock,
  isMissingScriptDialogueRpcError,
  removeDeletedDialogueRows,
  setScriptDialogueSpeakerSide,
} from '@/lib/script-system/scriptDialogueRpc';
import { deleteAssets } from '@/lib/services/libraryAssetsService';
import type { DocumentStateToken } from '@/lib/documents/documentStateTypes';
import { syncScriptDialogueDocumentWithConflictRetry } from '@/lib/script-system/scriptDialogueDocumentSyncClient';
import type { ScriptDialogueDocumentCommand } from '@/lib/script-system/scriptDialogueDocumentSync';
import {
  applySynchronizedDialogueOrder,
  planSynchronizedDialogueReorder,
} from '@/lib/script-system/scriptDialogueReorderSync';

type HistoryEntry =
  | {
      type: 'insert';
      actionRowId: string;
      speechRowId: string;
      afterRowId: string | null;
      speaker: string;
    }
  | {
      type: 'delete';
      snapshot: DeletedDialogueSnapshot;
    }
  | {
      type: 'update';
      rowId: string;
      contentKey: string;
      oldContent: string;
      newContent: string;
      rowName: string;
      propertyValues: Record<string, unknown>;
    }
  | {
      type: 'reorder';
      previousOrderIds: string[];
      nextOrderIds: string[];
    }
  | {
      type: 'speaker-change';
      updates: DialogueSpeakerUpdate[];
    }
  | {
      type: 'speaker-side';
      updates: DialogueSpeakerUpdate[];
    }
  | {
      type: 'source-insert';
      blockId: string;
      sourceText: string;
      afterText?: string;
      beforeText?: string;
      synchronizeOriginScript: boolean;
      speechType?: '4';
      derivedContent?: string;
    }
  | {
      type: 'source-edit';
      undo: Extract<ScriptDialogueDocumentCommand, { type: 'edit' }>;
      redo: Extract<ScriptDialogueDocumentCommand, { type: 'edit' }>;
    }
  | {
      type: 'source-delete';
      blockId: string;
      sourceText: string;
      restoreText: string;
      afterText?: string;
      beforeText?: string;
      speechType: '4';
      derivedContent: string;
    };

function createClientUuid(): string {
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

export function createSerializedCommandQueue(
  onPendingChange: (pending: number) => void,
) {
  let tail: Promise<void> = Promise.resolve();
  let pending = 0;

  return function enqueue<T>(command: () => Promise<T>): Promise<T> {
    pending += 1;
    onPendingChange(pending);
    const result = tail.then(command).finally(() => {
      pending -= 1;
      onPendingChange(pending);
    });
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}

export function resolveEditingBlockAfterFinish(
  currentBlockId: string | null,
  finishedBlockId: string,
): string | null {
  return currentBlockId === finishedBlockId ? null : currentBlockId;
}

export function applySavedDialogueContent(
  rows: AssetRow[],
  rowId: string,
  contentKey: string,
  content: string,
): AssetRow[] {
  return rows.map((row) => row.id === rowId
    ? { ...row, propertyValues: { ...row.propertyValues, [contentKey]: content } }
    : row);
}

export async function persistSourceBeforeDialogueRows<T>(
  syncSource: () => Promise<unknown>,
  writeRows: () => Promise<T>,
): Promise<T> {
  await syncSource();
  return writeRows();
}

export async function invalidateSynchronizedLibraryQueries(
  queryClient: {
    invalidateQueries: (options: {
      queryKey: readonly unknown[];
      refetchType: 'all';
    }) => Promise<unknown>;
  },
  libraryIds: readonly string[],
): Promise<void> {
  await Promise.all(libraryIds.flatMap((updatedLibraryId) => [
    queryClient.invalidateQueries({
      queryKey: queryKeys.library(updatedLibraryId),
      refetchType: 'all',
    }),
    queryClient.invalidateQueries({
      queryKey: queryKeys.libraryAssets(updatedLibraryId),
      refetchType: 'all',
    }),
  ]));
}

export type UseScriptDialogueEditorArgs = {
  supabase: SupabaseClient | null;
  libraryId: string;
  rows: AssetRow[];
  selectedRows: AssetRow[];
  fields: ScriptDialogueFieldKeys | null;
  projectId?: string;
  sourceDocumentId?: string | null;
  sourceToken?: DocumentStateToken | null;
};

function createDeletedDialogueSnapshot(
  rows: AssetRow[],
  block: ScriptDialogueBlock,
): DeletedDialogueSnapshot {
  const ids = [block.actionRowId, block.speechRowId].filter(
    (id): id is string => Boolean(id),
  );
  return {
    rows: ids.flatMap((id) => {
      const row = rows.find((item) => item.id === id);
      return row ? [{
        id: row.id,
        name: row.name,
        propertyValues: { ...row.propertyValues },
        rowIndex: row.rowIndex,
      }] : [];
    }),
    previousOrderIds: rows.map((row) => row.id),
  };
}

export function useScriptDialogueEditor({
  supabase,
  libraryId,
  rows,
  selectedRows,
  fields,
  projectId,
  sourceDocumentId,
  sourceToken,
}: UseScriptDialogueEditorArgs) {
  const queryClient = useQueryClient();
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [historyPast, setHistoryPastState] = useState<HistoryEntry[]>([]);
  const [historyFuture, setHistoryFutureState] = useState<HistoryEntry[]>([]);
  const historyPastRef = useRef<HistoryEntry[]>([]);
  const historyFutureRef = useRef<HistoryEntry[]>([]);
  const setHistoryPast = useCallback((update: HistoryEntry[] | ((current: HistoryEntry[]) => HistoryEntry[])) => {
    const next = typeof update === 'function' ? update(historyPastRef.current) : update;
    historyPastRef.current = next;
    setHistoryPastState(next);
  }, []);
  const setHistoryFuture = useCallback((update: HistoryEntry[] | ((current: HistoryEntry[]) => HistoryEntry[])) => {
    const next = typeof update === 'function' ? update(historyFutureRef.current) : update;
    historyFutureRef.current = next;
    setHistoryFutureState(next);
  }, []);
  const [pendingCommands, setPendingCommands] = useState(0);
  const sourceTokenRef = useRef(sourceToken ?? null);
  useEffect(() => {
    if (sourceToken) sourceTokenRef.current = sourceToken;
  }, [sourceToken]);
  const busyRef = useRef(false);
  const commandQueueRef = useRef<ReturnType<typeof createSerializedCommandQueue> | null>(null);
  if (!commandQueueRef.current) {
    commandQueueRef.current = createSerializedCommandQueue(setPendingCommands);
  }
  const enqueueCommand = commandQueueRef.current;

  const characters: ScriptDialogueCharacter[] = useMemo(
    () => (fields ? listScriptDialogueCharacters(rows, fields) : []),
    [fields, rows],
  );

  const blocks: ScriptDialogueBlock[] = useMemo(
    () => (fields ? buildScriptDialogueBlocks(selectedRows, fields) : []),
    [fields, selectedRows],
  );

  const allDialogueBlocks: ScriptDialogueBlock[] = useMemo(
    () => (fields ? buildScriptDialogueBlocks(rows, fields) : []),
    [fields, rows],
  );

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.libraryAssets(libraryId) });
  }, [libraryId, queryClient]);

  const pushHistory = useCallback((entry: HistoryEntry) => {
    setHistoryPast((prev) => [...prev, entry]);
    setHistoryFuture([]);
  }, [setHistoryFuture, setHistoryPast]);

  const isDerivedScript = Boolean(projectId && sourceDocumentId && sourceToken);

  const syncSource = useCallback(async (
    command: Parameters<typeof syncScriptDialogueDocumentWithConflictRetry>[0]['command'],
    synchronizeOriginScript = false,
  ) => {
    const expected = sourceTokenRef.current ?? sourceToken ?? null;
    if (!isDerivedScript || !projectId || !sourceDocumentId || !expected) return;
    const refreshExpected = async (): Promise<DocumentStateToken> => {
      const { data, error } = await supabase
        .from('documents')
        .select('collab_epoch, collab_revision')
        .eq('id', sourceDocumentId)
        .single();
      if (error || !data) throw new Error('Failed to refresh source document state');
      const latest = {
        epoch: Number(data.collab_epoch),
        revision: Number(data.collab_revision),
      };
      sourceTokenRef.current = latest;
      return latest;
    };
    const result = await syncScriptDialogueDocumentWithConflictRetry(
      {
        projectId,
        libraryId,
        documentId: sourceDocumentId,
        expected,
        command,
        ...(synchronizeOriginScript ? { synchronizeOriginScript: true } : {}),
      },
      refreshExpected,
    );
    sourceTokenRef.current = result.state.token;
    if (result.plotPlan) {
      queryClient.setQueryData<Record<string, unknown>>(
        queryKeys.library(libraryId),
        (current) => current ? { ...current, plot_plan: result.plotPlan } : current,
      );
    }
    await invalidateSynchronizedLibraryQueries(
      queryClient,
      result.updatedLibraryIds ?? [],
    );
    void queryClient.invalidateQueries({ queryKey: queryKeys.documentState(sourceDocumentId) });
    return result;
  }, [isDerivedScript, libraryId, projectId, queryClient, sourceDocumentId, sourceToken, supabase]);

  const insertSourceTextForDraft = useCallback(async (
    block: ScriptDialogueBlock,
    values: { action: string; dialogue: string },
  ) => {
    const index = allDialogueBlocks.findIndex((candidate) => candidate.id === block.id);
    if (index < 0 && allDialogueBlocks.length > 0) {
      throw new Error('Dialogue block is not available for source insertion');
    }
    const previousText = index > 0
      ? sourceTextForDialogueBlock(allDialogueBlocks[index - 1], 'last')
      : '';
    const nextText = index >= 0 && index < allDialogueBlocks.length - 1
      ? sourceTextForDialogueBlock(allDialogueBlocks[index + 1], 'first')
      : '';
    const action = values.action.trim();
    const dialogue = values.dialogue.trim();
    const commandText = action
      ? `${block.speaker.trim()}（${action}）：${dialogue}`
      : `${block.speaker.trim()}：${dialogue}`;
    if (previousText) {
      await syncSource({
        type: 'insert',
        blockId: block.id,
        text: commandText,
        afterText: previousText,
        ...(nextText ? { beforeText: nextText } : {}),
      });
      return;
    }
    if (nextText) {
      await syncSource({
        type: 'insert',
        blockId: block.id,
        text: commandText,
        beforeText: nextText,
      });
      return;
    }
    await syncSource({
      type: 'insert',
      blockId: block.id,
      text: commandText,
    });
  }, [allDialogueBlocks, syncSource]);

  const insertAfterBlock = useCallback(async (
    blockId: string | null,
    speaker: string,
    draft?: { action: string; dialogue: string },
    options?: { sourceBlockId?: string; afterRowId?: string; afterText?: string; beforeText?: string },
  ) => {
    if (!supabase || !fields || busyRef.current) return false;
    busyRef.current = true;
    const rowsBeforeInsert = queryClient.getQueryData<AssetRow[]>(
      queryKeys.libraryAssets(libraryId),
    ) ?? rows;
    let inserted:
      | Awaited<ReturnType<typeof insertScriptDialogueBlock>>
      | Awaited<ReturnType<typeof insertDialogueThreadAfter>>
      | undefined;
    try {
      const block = blockId ? allDialogueBlocks.find((item) => item.id === blockId) : null;
      const afterRowId = options?.afterRowId ?? (block
        ? (block.speechRowId ?? block.actionRowId ?? null)
        : (selectedRows[selectedRows.length - 1]?.id ?? null));

      const speechType = resolveSpeechTypeForSpeaker(speaker, rows, fields);
      if (isDerivedScript && draft && (draft.action.trim() || draft.dialogue.trim())) {
        const blockIndex = blockId
          ? allDialogueBlocks.findIndex((candidate) => candidate.id === blockId)
          : allDialogueBlocks.length - 1;
        const previous = blockIndex >= 0 ? allDialogueBlocks[blockIndex] : undefined;
        const next = blockIndex >= 0 ? allDialogueBlocks[blockIndex + 1] : allDialogueBlocks[0];
        const sourceText = draft.action.trim()
          ? `${speaker}（${draft.action.trim()}）：${draft.dialogue.trim()}`
          : `${speaker}：${draft.dialogue.trim()}`;
        const sourceBlockId = options?.sourceBlockId ?? createClientUuid();
        const afterText = options?.afterText ?? (previous ? sourceTextForDialogueBlock(previous, 'last') : undefined);
        const beforeText = options?.afterText !== undefined
          ? options.beforeText
          : next ? sourceTextForDialogueBlock(next, 'first') : undefined;
        await syncSource({
          type: 'insert',
          blockId: sourceBlockId,
          text: sourceText,
          ...(afterText ? { afterText } : {}),
          ...(beforeText ? { beforeText } : {}),
        }, true);
        pushHistory({
          type: 'source-insert',
          blockId: sourceBlockId,
          sourceText,
          ...(afterText ? { afterText } : {}),
          ...(beforeText ? { beforeText } : {}),
          synchronizeOriginScript: true,
        });
        void refresh();
        return true;
      }
      let usedLegacyMutation = false;
      try {
        const rpcInserted = await insertScriptDialogueBlock({
          supabase,
          libraryId,
          afterRowId,
          speaker,
          speechType,
          fields,
        });
        inserted = rpcInserted;
        queryClient.setQueryData<AssetRow[]>(
          queryKeys.libraryAssets(libraryId),
          (current = rows) => applyInsertedDialogueRows(current, rpcInserted),
        );
      } catch (error) {
        if (!isMissingScriptDialogueRpcError(error)) throw error;
        usedLegacyMutation = true;
        inserted = await insertDialogueThreadAfter({
          supabase,
          libraryId,
          rows,
          fields,
          afterRowId,
          speaker,
        });
      }
      if (draft && (draft.action.trim() || draft.dialogue.trim())) {
        const blockIndex = blockId
          ? allDialogueBlocks.findIndex((candidate) => candidate.id === blockId)
          : allDialogueBlocks.length - 1;
        const previous = blockIndex >= 0 ? allDialogueBlocks[blockIndex] : undefined;
        const next = blockIndex >= 0 ? allDialogueBlocks[blockIndex + 1] : allDialogueBlocks[0];
        const sourceText = draft.action.trim()
          ? `${speaker}（${draft.action.trim()}）：${draft.dialogue.trim()}`
          : `${speaker}：${draft.dialogue.trim()}`;
        const afterText = options?.afterText ?? (previous ? sourceTextForDialogueBlock(previous, 'last') : undefined);
        const beforeText = options?.afterText !== undefined
          ? options.beforeText
          : next ? sourceTextForDialogueBlock(next, 'first') : undefined;
        await syncSource({
          type: 'insert',
          blockId: inserted.speechRowId,
          text: sourceText,
          ...(afterText ? { afterText } : {}),
          ...(beforeText ? { beforeText } : {}),
        });
        const { updateAsset } = await import('@/lib/services/libraryAssetsService');
        await Promise.all([
          updateAsset(supabase, inserted.actionRowId, speaker, {
            [fields.typeKey]: '3',
            [fields.nameKey]: speaker,
            [fields.contentKey]: draft.action,
          }),
          updateAsset(supabase, inserted.speechRowId, speaker, {
            [fields.typeKey]: speechType,
            [fields.nameKey]: speaker,
            [fields.contentKey]: draft.dialogue,
          }),
        ]);
        queryClient.setQueryData<AssetRow[]>(
          queryKeys.libraryAssets(libraryId),
          (current = rows) => current.map((row) => {
            if (row.id === inserted.actionRowId) {
              return {
                ...row,
                propertyValues: { ...row.propertyValues, [fields.contentKey]: draft.action },
              };
            }
            if (row.id === inserted.speechRowId) {
              return {
                ...row,
                propertyValues: { ...row.propertyValues, [fields.contentKey]: draft.dialogue },
              };
            }
            return row;
          }),
        );
      }
      pushHistory({
        type: 'insert',
        actionRowId: inserted.actionRowId,
        speechRowId: inserted.speechRowId,
        afterRowId,
        speaker,
      });
      setEditingBlockId(inserted.speechRowId);
      if (usedLegacyMutation) await refresh();
      else void refresh();
      return true;
    } catch (error) {
      if (inserted) {
        const insertedIds = [inserted.actionRowId, inserted.speechRowId];
        try {
          await deleteScriptDialogueBlock({
            supabase,
            libraryId,
            actionRowId: inserted.actionRowId,
            speechRowId: inserted.speechRowId,
          });
        } catch (rollbackError) {
          try {
            await deleteAssets(supabase, insertedIds);
          } catch (fallbackError) {
            console.error('Failed to roll back inserted dialogue rows', rollbackError, fallbackError);
          }
        }
        queryClient.setQueryData<AssetRow[]>(
          queryKeys.libraryAssets(libraryId),
          removeDeletedDialogueRows(rowsBeforeInsert, insertedIds),
        );
      }
      console.error(error);
      showErrorToast('Failed to add dialogue');
      await refresh();
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [allDialogueBlocks, fields, isDerivedScript, libraryId, pushHistory, queryClient, refresh, rows, selectedRows, supabase, syncSource]);

  const insertSourceBlock = useCallback(async (input: {
    kind: 'scene' | 'narration';
    text: string;
    afterText?: string;
    sourceBlockId?: string;
  }) => {
    if (!isDerivedScript || !input.text.trim() || busyRef.current) return false;
    busyRef.current = true;
    const blockId = input.sourceBlockId ?? createClientUuid();
    const sourceText = input.kind === 'scene'
      ? `**${input.text.trim()}**`
      : `*${input.text.trim()}*`;
    const synchronizeOriginScript = input.kind === 'scene';
    try {
      await syncSource({
        type: 'insert',
        blockId,
        text: sourceText,
        ...(input.afterText ? { afterText: input.afterText } : {}),
        ...(input.kind === 'scene' ? { speechType: '4', derivedContent: '' } : {}),
      }, synchronizeOriginScript);
      pushHistory({
        type: 'source-insert',
        blockId,
        sourceText,
        ...(input.afterText ? { afterText: input.afterText } : {}),
        synchronizeOriginScript,
        ...(input.kind === 'scene' ? { speechType: '4', derivedContent: '' } : {}),
      });
      await refresh();
      return true;
    } catch (error) {
      console.error(error);
      showErrorToast(`Failed to add ${input.kind}`);
      await refresh();
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [isDerivedScript, pushHistory, refresh, syncSource]);

  const rollbackSourceInsert = useCallback(async (input: {
    blockId: string;
    sourceText: string;
    synchronizeOriginScript: boolean;
  }) => {
    if (!isDerivedScript || busyRef.current) return false;
    busyRef.current = true;
    try {
      await syncSource({
        type: 'delete',
        blockId: input.blockId,
        previousTexts: [input.sourceText],
      }, input.synchronizeOriginScript);
      setHistoryPast((previous) => {
        const latest = previous[previous.length - 1];
        return latest?.type === 'source-insert' && latest.blockId === input.blockId
          ? previous.slice(0, -1)
          : previous;
      });
      void refresh();
      return true;
    } catch (error) {
      console.error(error);
      showErrorToast('Failed to roll back split insertion');
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [isDerivedScript, refresh, setHistoryPast, syncSource]);

  const saveSourceBlock = useCallback(async (input: {
    blockId: string;
    previousText: string;
    nextText: string;
  }) => {
    if (!isDerivedScript || !input.nextText.trim() || busyRef.current) return false;
    if (input.previousText === input.nextText) return true;
    busyRef.current = true;
    const redo: Extract<ScriptDialogueDocumentCommand, { type: 'edit' }> = {
      type: 'edit',
      role: 'narration',
      blockId: input.blockId,
      previousText: input.previousText,
      nextText: input.nextText,
    };
    const undo: Extract<ScriptDialogueDocumentCommand, { type: 'edit' }> = {
      ...redo,
      previousText: input.nextText,
      nextText: input.previousText,
    };
    try {
      await syncSource(redo, true);
      pushHistory({ type: 'source-edit', undo, redo });
      void refresh();
      return true;
    } catch (error) {
      console.error(error);
      showErrorToast('Failed to save scene');
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [isDerivedScript, pushHistory, refresh, syncSource]);

  const convertSourceBlock = useCallback(async (input: {
    blockId: string;
    previousText: string;
    text: string;
    previousKind: 'dialogue' | 'narration';
    nextKind: 'dialogue' | 'narration';
    previousSpeaker?: string;
    nextSpeaker?: string;
    previousSpeechType?: '1' | '2';
    pairedCueBlockId?: string;
    pairedCueText?: string;
    pairedSpeechText?: string;
  }) => {
    if (!isDerivedScript || busyRef.current) return false;
    const nextSpeaker = input.nextKind === 'dialogue' ? input.nextSpeaker?.trim() : 'Narrator';
    if (!nextSpeaker) return false;
    const nextSpeechType = input.nextKind === 'dialogue'
      ? resolveSpeechTypeForSpeaker(nextSpeaker, rows, fields ?? {})
      : '3';
    const nextText = input.nextKind === 'dialogue'
      ? `${nextSpeaker}：${input.text}`
      : input.text;
    const previousSpeechType = input.previousKind === 'dialogue'
      ? input.previousSpeechType ?? resolveSpeechTypeForSpeaker(input.previousSpeaker ?? '', rows, fields ?? {})
      : '3';
    const redoBase: Extract<ScriptDialogueDocumentCommand, { type: 'edit' }> = {
      type: 'edit',
      role: 'narration',
      blockId: input.blockId,
      previousText: input.previousText,
      nextText,
      sourceFormat: input.nextKind === 'dialogue' ? 'plain' : 'emphasis',
      speechType: nextSpeechType,
      speaker: nextSpeaker,
    };
    const cueMetadata = input.pairedCueBlockId
      && input.pairedCueText
      && input.pairedSpeechText
      ? {
        pairedCueBlockId: input.pairedCueBlockId,
        pairedCueText: input.pairedCueText,
        pairedSpeechText: input.pairedSpeechText,
      }
      : {};
    const candidateRedo = { ...redoBase, ...cueMetadata };
    busyRef.current = true;
    try {
      const result = await syncSource(candidateRedo, true);
      const cueWasChanged = Boolean(
        input.pairedCueBlockId
        && result?.changedBlockIds?.includes(input.pairedCueBlockId),
      );
      const persistedCueMetadata = cueWasChanged ? cueMetadata : {};
      const redo: Extract<ScriptDialogueDocumentCommand, { type: 'edit' }> = {
        ...redoBase,
        ...persistedCueMetadata,
      };
      const undo: Extract<ScriptDialogueDocumentCommand, { type: 'edit' }> = {
        type: 'edit',
        role: 'narration',
        blockId: input.blockId,
        previousText: nextText,
        nextText: input.previousText,
        sourceFormat: input.previousKind === 'dialogue' ? 'plain' : 'emphasis',
        speechType: previousSpeechType,
        speaker: input.previousKind === 'dialogue' ? input.previousSpeaker : 'Narrator',
        ...persistedCueMetadata,
      };
      pushHistory({ type: 'source-edit', undo, redo });
      void refresh();
      return true;
    } catch (error) {
      console.error(error);
      showErrorToast('Failed to convert row');
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [fields, isDerivedScript, pushHistory, refresh, rows, syncSource]);

  const deleteSourceBlock = useCallback(async (input: {
    blockId: string;
    sourceText: string;
    afterText?: string;
    beforeText?: string;
  }) => {
    if (!isDerivedScript || busyRef.current) return false;
    busyRef.current = true;
    try {
      await syncSource({
        type: 'delete',
        blockId: input.blockId,
        previousTexts: [input.sourceText],
      }, true);
      const sourceRow = rows.find((row) => row.id === input.blockId);
      pushHistory({
        type: 'source-delete',
        blockId: input.blockId,
        sourceText: input.sourceText,
        restoreText: `**${input.sourceText}**`,
        ...(input.afterText ? { afterText: input.afterText } : {}),
        ...(input.beforeText ? { beforeText: input.beforeText } : {}),
        speechType: '4',
        derivedContent: String(
          fields?.contentKey ? sourceRow?.propertyValues[fields.contentKey] ?? '' : '',
        ),
      });
      void refresh();
      return true;
    } catch (error) {
      console.error(error);
      showErrorToast('Failed to delete scene');
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [fields?.contentKey, isDerivedScript, pushHistory, refresh, rows, syncSource]);

  const saveBlock = useCallback(async (
    blockId: string,
    values: { action: string; dialogue: string },
  ) => {
    if (!supabase || !fields || busyRef.current) return false;
    const block = blocks.find((item) => item.id === blockId);
    if (!block) return false;
    const actionChanged = values.action !== block.action;
    const dialogueChanged = values.dialogue !== block.dialogue;
    if (!actionChanged && !dialogueChanged) return true;

    busyRef.current = true;
    try {
      if (isDerivedScript && (block.action.trim() || block.dialogue.trim())) {
        const redo: Extract<ScriptDialogueDocumentCommand, { type: 'edit' }> = block.speechType === '3'
          ? {
              type: 'edit', blockId: block.id, role: 'narration',
              previousText: block.dialogue || block.action,
              nextText: values.dialogue || values.action,
            }
          : {
              type: 'edit', blockId: block.id, role: 'action',
              previousText: block.action, previousDialogue: block.dialogue,
              nextText: values.action, speaker: block.speaker, dialogue: values.dialogue,
            };
        const undo: Extract<ScriptDialogueDocumentCommand, { type: 'edit' }> = block.speechType === '3'
          ? { ...redo, previousText: values.dialogue || values.action, nextText: block.dialogue || block.action }
          : {
              ...redo, previousText: values.action, previousDialogue: values.dialogue,
              nextText: block.action, dialogue: block.dialogue,
            };
        const result = await syncSource(redo, true);
        const applied = result?.appliedCommand;
        if (applied?.type === 'edit' && applied.role === 'action') {
          pushHistory({
            type: 'source-edit', redo: applied,
            undo: {
              ...applied, previousText: applied.nextText, previousDialogue: applied.dialogue,
              nextText: applied.previousText, dialogue: applied.previousDialogue,
            },
          });
        } else {
          pushHistory({ type: 'source-edit', undo, redo });
        }
        void refresh();
        return true;
      }
      const writeSource = async () => {
        if (!isDerivedScript) return;
        if (values.action.trim() || values.dialogue.trim()) {
          await insertSourceTextForDraft(block, values);
        }
      };
      const {
        workingRows,
        actionRowId,
        speechRowId,
        completedUpdates,
      } = await persistSourceBeforeDialogueRows(
        writeSource,
        async () => {
          let nextRows = queryClient.getQueryData<AssetRow[]>(
            queryKeys.libraryAssets(libraryId),
          ) ?? rows;
          let nextActionRowId = block.actionRowId;
          let nextSpeechRowId = block.speechRowId;
          if (actionChanged && values.action.trim() && !nextActionRowId) {
            const ensured = await ensureActionRowForBlock({
              supabase,
              libraryId,
              rows: nextRows,
              fields,
              block,
            });
            nextActionRowId = ensured.actionRowId;
            await refresh();
            nextRows = queryClient.getQueryData<AssetRow[]>(
              queryKeys.libraryAssets(libraryId),
            ) ?? nextRows;
          }
          if (dialogueChanged && values.dialogue.trim() && !nextSpeechRowId) {
            const ensured = await ensureSpeechRowForBlock({
              supabase,
              libraryId,
              rows: nextRows,
              fields,
              block: { ...block, actionRowId: nextActionRowId },
            });
            nextSpeechRowId = ensured.speechRowId;
            await refresh();
            nextRows = queryClient.getQueryData<AssetRow[]>(
              queryKeys.libraryAssets(libraryId),
            ) ?? nextRows;
          }

          const actionRow = nextActionRowId
            ? nextRows.find((row) => row.id === nextActionRowId)
            : undefined;
          const speechRow = nextSpeechRowId
            ? nextRows.find((row) => row.id === nextSpeechRowId)
            : undefined;
          if (actionChanged && nextActionRowId && !actionRow) {
            throw new Error('Action row missing after ensure');
          }
          if (dialogueChanged && nextSpeechRowId && !speechRow) {
            throw new Error('Speech row missing after ensure');
          }

          const rowUpdates = [
            ...(actionChanged && actionRow
              ? [{ row: actionRow, content: values.action }]
              : []),
            ...(dialogueChanged && speechRow
              ? [{ row: speechRow, content: values.dialogue }]
              : []),
          ];
          return {
            workingRows: nextRows,
            actionRowId: nextActionRowId,
            speechRowId: nextSpeechRowId,
            completedUpdates: await updateDialogueRowsContent({
              supabase,
              contentKey: fields.contentKey,
              updates: rowUpdates,
            }),
          };
        },
      );

      queryClient.setQueryData<AssetRow[]>(
        queryKeys.libraryAssets(libraryId),
        (current = workingRows) => completedUpdates.reduce(
          (nextRows, update) => applySavedDialogueContent(
            nextRows,
            update.row.id,
            fields.contentKey,
            update.newContent,
          ),
          current,
        ),
      );
      for (const update of completedUpdates) {
        pushHistory({
          type: 'update',
          rowId: update.row.id,
          contentKey: fields.contentKey,
          oldContent: update.oldContent,
          newContent: update.newContent,
          rowName: update.row.name,
          propertyValues: { ...update.row.propertyValues },
        });
      }
      if (speechRowId && speechRowId !== blockId) setEditingBlockId(speechRowId);
      void refresh();
      return true;
    } catch (error) {
      console.error(error);
      showErrorToast('Failed to save dialogue');
      await refresh();
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [blocks, fields, insertSourceTextForDraft, isDerivedScript, libraryId, pushHistory, queryClient, refresh, rows, supabase, syncSource]);

  const deleteBlock = useCallback(async (blockId: string) => {
    if (!supabase || !fields || busyRef.current) return false;
    const block = blocks.find((item) => item.id === blockId);
    if (!block) return false;
    busyRef.current = true;
    try {
      const currentRows = queryClient.getQueryData<AssetRow[]>(
        queryKeys.libraryAssets(libraryId),
      ) ?? rows;
      const snapshot = createDeletedDialogueSnapshot(currentRows, block);
      if (isDerivedScript) {
        const previousTexts = block.speechType === '3'
          ? [sourceTextForDialogueBlock(block, 'last')].filter(Boolean)
          : [block.action, block.dialogue && `${block.speaker}：${block.dialogue}`].filter(Boolean);
        if (previousTexts.length > 0) {
          await syncSource({ type: 'delete', blockId: block.id, previousTexts });
        }
      }
      let deletedIds: string[];
      let usedLegacyMutation = false;
      try {
        deletedIds = await deleteScriptDialogueBlock({
          supabase,
          libraryId,
          actionRowId: block.actionRowId,
          speechRowId: block.speechRowId,
        });
      } catch (error) {
        if (!isMissingScriptDialogueRpcError(error)) throw error;
        usedLegacyMutation = true;
        await deleteDialogueBlock({ supabase, rows: currentRows, block });
        deletedIds = snapshot.rows.map((row) => row.id);
      }
      queryClient.setQueryData<AssetRow[]>(
        queryKeys.libraryAssets(libraryId),
        (current = currentRows) => removeDeletedDialogueRows(current, deletedIds),
      );
      pushHistory({ type: 'delete', snapshot });
      if (editingBlockId === blockId) setEditingBlockId(null);
      if (usedLegacyMutation) await refresh();
      else void refresh();
      return true;
    } catch (error) {
      console.error(error);
      showErrorToast('Failed to delete dialogue');
      await refresh();
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [blocks, editingBlockId, fields, isDerivedScript, libraryId, pushHistory, queryClient, refresh, rows, supabase, syncSource]);

  const changeBlockSpeaker = useCallback(async (blockId: string, speaker: string) => {
    if (!supabase || !fields || busyRef.current) return false;
    const block = blocks.find((item) => item.id === blockId);
    const nextSpeaker = speaker.trim();
    const character = characters.find((item) => item.name === nextSpeaker);
    if (!block || !nextSpeaker) return false;
    if (block.speaker === nextSpeaker) return true;

    busyRef.current = true;
    try {
      if (isDerivedScript && block.dialogue) {
        await syncSource({
          type: 'edit',
          blockId: block.id,
          role: 'speech',
          previousText: `${block.speaker}：${block.dialogue}`,
          nextText: `${nextSpeaker}：${block.dialogue}`,
        });
      }
      const updates = await updateDialogueBlockSpeaker({
        supabase,
        rows,
        fields,
        block,
        speaker: nextSpeaker,
        speechType: character ? (character.speechType === '1' ? '1' : '2') : resolveSpeechTypeForSpeaker(nextSpeaker, rows, fields),
      });
      pushHistory({ type: 'speaker-change', updates });
      await refresh();
      return true;
    } catch (error) {
      console.error(error);
      showErrorToast('Failed to change character');
      await refresh();
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [blocks, characters, fields, isDerivedScript, pushHistory, refresh, rows, supabase, syncSource]);

  const changeSpeakerSide = useCallback(async (
    speaker: string,
    side: 'left' | 'right',
  ) => {
    if (!supabase || !fields || busyRef.current) return false;
    await queryClient.cancelQueries({ queryKey: queryKeys.libraryAssets(libraryId) });
    const currentRows = queryClient.getQueryData<AssetRow[]>(
      queryKeys.libraryAssets(libraryId),
    ) ?? rows;
    const plannedUpdates = planDialogueSpeakerSideUpdates({
      rows: currentRows,
      fields,
      speaker,
      side,
    });
    if (plannedUpdates.length === 0) return true;

    busyRef.current = true;
    queryClient.setQueryData<AssetRow[]>(
      queryKeys.libraryAssets(libraryId),
      applyDialogueSpeakerUpdates(currentRows, plannedUpdates),
    );
    try {
      let updates = plannedUpdates;
      try {
        await setScriptDialogueSpeakerSide({
          supabase,
          libraryId,
          fields,
          speaker,
          side,
        });
      } catch (error) {
        if (!isMissingScriptDialogueRpcError(error)) throw error;
        updates = await updateDialogueSpeakerSide({
          supabase,
          rows: currentRows,
          fields,
          speaker,
          side,
        });
      }
      pushHistory({ type: 'speaker-side', updates });
      void refresh();
      return true;
    } catch (error) {
      queryClient.setQueryData<AssetRow[]>(
        queryKeys.libraryAssets(libraryId),
        (current = currentRows) => rollbackDialogueSpeakerSide(
          current,
          plannedUpdates,
          fields.typeKey,
        ),
      );
      console.error(error);
      showErrorToast('Failed to change character position');
      void refresh();
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [fields, libraryId, pushHistory, queryClient, refresh, rows, supabase]);

  const persistSpeakerSide = useCallback(async (
    speaker: string,
    side: 'left' | 'right',
    currentRows: AssetRow[],
  ) => {
    try {
      await setScriptDialogueSpeakerSide({
        supabase: supabase!,
        libraryId,
        fields: fields!,
        speaker,
        side,
      });
    } catch (error) {
      if (!isMissingScriptDialogueRpcError(error)) throw error;
      await updateDialogueSpeakerSide({
        supabase: supabase!,
        rows: currentRows,
        fields: fields!,
        speaker,
        side,
      });
    }
  }, [fields, libraryId, supabase]);

  const applySpeakerSideHistory = useCallback(async (
    updates: DialogueSpeakerUpdate[],
    direction: 'undo' | 'redo',
  ) => {
    const firstUpdate = updates[0];
    if (!firstUpdate || !fields) throw new Error('Speaker-side history is missing its dialogue fields');
    const propertyValues = direction === 'undo'
      ? firstUpdate.oldPropertyValues
      : firstUpdate.newPropertyValues;
    const speaker = String(propertyValues[fields.nameKey] ?? '').trim();
    const speechType = String(propertyValues[fields.typeKey] ?? '').trim();
    if (!speaker || (speechType !== '1' && speechType !== '2')) {
      throw new Error('Speaker-side history is invalid');
    }
    const currentRows = queryClient.getQueryData<AssetRow[]>(queryKeys.libraryAssets(libraryId)) ?? rows;
    await persistSpeakerSide(speaker, speechType === '1' ? 'right' : 'left', currentRows);
  }, [fields, libraryId, persistSpeakerSide, queryClient, rows]);

  const reorderBlock = useCallback(async (fromIndex: number, toIndex: number) => {
    if (!supabase || !fields || busyRef.current) return false;
    busyRef.current = true;
    try {
      const synchronizedPlan = planSynchronizedDialogueReorder({
        blocks,
        rows,
        fromIndex,
        toIndex,
      });
      if (!synchronizedPlan) return true;
      if (isDerivedScript) {
        await syncSource(synchronizedPlan.command);
        queryClient.setQueryData<AssetRow[]>(
          queryKeys.libraryAssets(libraryId),
          (current = rows) => applySynchronizedDialogueOrder(
            current,
            synchronizedPlan.nextOrderIds,
          ),
        );
        pushHistory({
          type: 'reorder',
          previousOrderIds: synchronizedPlan.previousOrderIds,
          nextOrderIds: synchronizedPlan.nextOrderIds,
        });
        void queryClient.invalidateQueries({ queryKey: queryKeys.library(libraryId) });
        void refresh();
        return true;
      }
      const blockOrderIds = blocks.map((block) => block.id);
      const blockRowIds = new Map(
        blocks.map((block) => [
          block.id,
          [block.actionRowId, block.speechRowId].filter((id): id is string => Boolean(id)),
        ]),
      );
      const result = await reorderDialogueBlock({
        supabase,
        libraryId,
        rows,
        blockOrderIds,
        fromIndex,
        toIndex,
        blockRowIds,
      });
      if (result.previousOrderIds.join() !== result.nextOrderIds.join()) {
        pushHistory({
          type: 'reorder',
          previousOrderIds: result.previousOrderIds,
          nextOrderIds: result.nextOrderIds,
        });
      }
      await refresh();
      return true;
    } catch (error) {
      console.error(error);
      showErrorToast('Failed to reorder dialogue');
      await refresh();
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [blocks, fields, isDerivedScript, libraryId, pushHistory, queryClient, refresh, rows, supabase, syncSource]);

  const undo = useCallback(async () => {
    if (!supabase || !fields || busyRef.current || historyPastRef.current.length === 0) return false;
    const entry = historyPastRef.current[historyPastRef.current.length - 1];
    busyRef.current = true;
    try {
      if (entry.type === 'insert') {
        await deleteAssets(supabase, [entry.actionRowId, entry.speechRowId]);
        setHistoryPast((prev) => prev.slice(0, -1));
        setHistoryFuture((prev) => [entry, ...prev]);
      } else if (entry.type === 'delete') {
        const cached = queryClient.getQueryData<AssetRow[]>(queryKeys.libraryAssets(libraryId)) ?? rows;
        const restoredSnapshot = await restoreDeletedDialogueBlock({
          supabase,
          libraryId,
          currentRows: cached,
          snapshot: entry.snapshot,
        });
        setHistoryPast((prev) => prev.slice(0, -1));
        setHistoryFuture((prev) => [{ type: 'delete', snapshot: restoredSnapshot }, ...prev]);
      } else if (entry.type === 'update') {
        const cached = queryClient.getQueryData<AssetRow[]>(queryKeys.libraryAssets(libraryId)) ?? rows;
        const row = cached.find((item) => item.id === entry.rowId);
        if (row) {
          const { updateAsset } = await import('@/lib/services/libraryAssetsService');
          await updateAsset(supabase, row.id, row.name, {
            ...row.propertyValues,
            [entry.contentKey]: entry.oldContent,
          });
        }
        setHistoryPast((prev) => prev.slice(0, -1));
        setHistoryFuture((prev) => [entry, ...prev]);
      } else if (entry.type === 'reorder') {
        await applyRowOrder({
          supabase,
          libraryId,
          orderIds: entry.previousOrderIds,
        });
        setHistoryPast((prev) => prev.slice(0, -1));
        setHistoryFuture((prev) => [entry, ...prev]);
      } else if (entry.type === 'speaker-change') {
        const { updateAsset } = await import('@/lib/services/libraryAssetsService');
        await Promise.all(entry.updates.map((update) => updateAsset(
          supabase,
          update.rowId,
          update.oldName,
          update.oldPropertyValues,
        )));
        setHistoryPast((prev) => prev.slice(0, -1));
        setHistoryFuture((prev) => [entry, ...prev]);
      } else if (entry.type === 'speaker-side') {
        await applySpeakerSideHistory(entry.updates, 'undo');
        setHistoryPast((prev) => prev.slice(0, -1));
        setHistoryFuture((prev) => [entry, ...prev]);
      } else if (entry.type === 'source-insert') {
        await syncSource({
          type: 'delete',
          blockId: entry.blockId,
          previousTexts: [entry.sourceText],
        }, entry.synchronizeOriginScript);
        setHistoryPast((prev) => prev.slice(0, -1));
        setHistoryFuture((prev) => [entry, ...prev]);
      } else if (entry.type === 'source-edit') {
        await syncSource(entry.undo, true);
        setHistoryPast((prev) => prev.slice(0, -1));
        setHistoryFuture((prev) => [entry, ...prev]);
      } else if (entry.type === 'source-delete') {
        await syncSource({
          type: 'insert',
          blockId: entry.blockId,
          text: entry.restoreText,
          ...(entry.afterText ? { afterText: entry.afterText } : {}),
          ...(entry.beforeText ? { beforeText: entry.beforeText } : {}),
          speechType: entry.speechType,
          derivedContent: entry.derivedContent,
        }, true);
        setHistoryPast((prev) => prev.slice(0, -1));
        setHistoryFuture((prev) => [entry, ...prev]);
      }
      await refresh();
      return true;
    } catch (error) {
      console.error(error);
      showErrorToast('Undo failed');
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [applySpeakerSideHistory, fields, libraryId, queryClient, refresh, rows, setHistoryFuture, setHistoryPast, supabase, syncSource]);

  const redo = useCallback(async () => {
    if (!supabase || !fields || busyRef.current || historyFutureRef.current.length === 0) return false;
    const entry = historyFutureRef.current[0];
    busyRef.current = true;
    try {
      let nextEntry = entry;
      if (entry.type === 'insert') {
        const inserted = await insertDialogueThreadAfter({
          supabase,
          libraryId,
          rows: queryClient.getQueryData<AssetRow[]>(queryKeys.libraryAssets(libraryId)) ?? rows,
          fields,
          afterRowId: entry.afterRowId,
          speaker: entry.speaker,
        });
        nextEntry = {
          ...entry,
          actionRowId: inserted.actionRowId,
          speechRowId: inserted.speechRowId,
        };
        setEditingBlockId(inserted.speechRowId);
      } else if (entry.type === 'delete') {
        const ids = entry.snapshot.rows.map((row) => row.id);
        const cached = queryClient.getQueryData<AssetRow[]>(queryKeys.libraryAssets(libraryId)) ?? rows;
        const existing = ids.filter((id) => cached.some((row) => row.id === id));
        if (existing.length > 0) {
          await deleteAssets(supabase, existing);
        }
      } else if (entry.type === 'update') {
        const cached = queryClient.getQueryData<AssetRow[]>(queryKeys.libraryAssets(libraryId)) ?? rows;
        const row = cached.find((item) => item.id === entry.rowId);
        if (row) {
          const { updateAsset } = await import('@/lib/services/libraryAssetsService');
          await updateAsset(supabase, row.id, row.name, {
            ...row.propertyValues,
            [entry.contentKey]: entry.newContent,
          });
        }
      } else if (entry.type === 'reorder') {
        await applyRowOrder({
          supabase,
          libraryId,
          orderIds: entry.nextOrderIds,
        });
      } else if (entry.type === 'speaker-change') {
        const { updateAsset } = await import('@/lib/services/libraryAssetsService');
        await Promise.all(entry.updates.map((update) => updateAsset(
          supabase,
          update.rowId,
          update.newName,
          update.newPropertyValues,
        )));
      } else if (entry.type === 'speaker-side') {
        await applySpeakerSideHistory(entry.updates, 'redo');
      } else if (entry.type === 'source-insert') {
        await syncSource({
          type: 'insert',
          blockId: entry.blockId,
          text: entry.sourceText,
          ...(entry.afterText ? { afterText: entry.afterText } : {}),
          ...(entry.beforeText ? { beforeText: entry.beforeText } : {}),
          ...(entry.speechType ? { speechType: entry.speechType } : {}),
          ...(entry.derivedContent !== undefined ? { derivedContent: entry.derivedContent } : {}),
        }, entry.synchronizeOriginScript);
      } else if (entry.type === 'source-edit') {
        await syncSource(entry.redo, true);
      } else if (entry.type === 'source-delete') {
        await syncSource({
          type: 'delete',
          blockId: entry.blockId,
          previousTexts: [entry.sourceText],
        }, true);
      }
      setHistoryFuture((prev) => prev.slice(1));
      setHistoryPast((prev) => [...prev, nextEntry]);
      await refresh();
      return true;
    } catch (error) {
      console.error(error);
      showErrorToast('Redo failed');
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [applySpeakerSideHistory, fields, libraryId, queryClient, refresh, rows, setHistoryFuture, setHistoryPast, supabase, syncSource]);

  const queuedInsertAfterBlock = useCallback(
    (
      blockId: string | null,
      speaker: string,
      draft?: { action: string; dialogue: string },
      options?: { sourceBlockId?: string; afterRowId?: string; afterText?: string; beforeText?: string },
    ) => enqueueCommand(
      () => insertAfterBlock(blockId, speaker, draft, options),
    ),
    [enqueueCommand, insertAfterBlock],
  );
  const queuedSaveBlock = useCallback(
    (blockId: string, values: { action: string; dialogue: string }) => enqueueCommand(
      () => saveBlock(blockId, values),
    ),
    [enqueueCommand, saveBlock],
  );
  const queuedInsertSourceBlock = useCallback(
    (input: {
      kind: 'scene' | 'narration';
      text: string;
      afterText?: string;
      sourceBlockId?: string;
    }) => (
      enqueueCommand(() => insertSourceBlock(input))
    ),
    [enqueueCommand, insertSourceBlock],
  );
  const queuedRollbackSourceInsert = useCallback(
    (input: Parameters<typeof rollbackSourceInsert>[0]) => (
      enqueueCommand(() => rollbackSourceInsert(input))
    ),
    [enqueueCommand, rollbackSourceInsert],
  );
  const queuedSaveSourceBlock = useCallback(
    (input: { blockId: string; previousText: string; nextText: string }) => (
      enqueueCommand(() => saveSourceBlock(input))
    ),
    [enqueueCommand, saveSourceBlock],
  );
  const queuedDeleteSourceBlock = useCallback(
    (input: { blockId: string; sourceText: string; afterText?: string; beforeText?: string }) => (
      enqueueCommand(() => deleteSourceBlock(input))
    ),
    [deleteSourceBlock, enqueueCommand],
  );
  const queuedConvertSourceBlock = useCallback(
    (input: Parameters<typeof convertSourceBlock>[0]) => (
      enqueueCommand(() => convertSourceBlock(input))
    ),
    [convertSourceBlock, enqueueCommand],
  );
  const queuedDeleteBlock = useCallback(
    (blockId: string) => enqueueCommand(() => deleteBlock(blockId)),
    [deleteBlock, enqueueCommand],
  );
  const queuedChangeBlockSpeaker = useCallback(
    (blockId: string, speaker: string) => enqueueCommand(
      () => changeBlockSpeaker(blockId, speaker),
    ),
    [changeBlockSpeaker, enqueueCommand],
  );
  const queuedChangeSpeakerSide = useCallback(
    (speaker: string, side: 'left' | 'right') => enqueueCommand(
      () => changeSpeakerSide(speaker, side),
    ),
    [changeSpeakerSide, enqueueCommand],
  );
  const queuedReorderBlock = useCallback(
    (fromIndex: number, toIndex: number) => enqueueCommand(
      () => reorderBlock(fromIndex, toIndex),
    ),
    [enqueueCommand, reorderBlock],
  );
  const queuedUndo = useCallback(
    () => enqueueCommand(undo),
    [enqueueCommand, undo],
  );
  const queuedRedo = useCallback(
    () => enqueueCommand(redo),
    [enqueueCommand, redo],
  );
  const isBusy = pendingCommands > 0;
  const finishEditingBlock = useCallback((blockId: string) => {
    setEditingBlockId((current) => resolveEditingBlockAfterFinish(current, blockId));
  }, []);

  return {
    enabled: Boolean(supabase && fields),
    waitForIdle: () => enqueueCommand(async () => true),
    refreshAfterFlow: async () => {
      setHistoryPast([]);
      setHistoryFuture([]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.library(libraryId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.libraryAssets(libraryId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.librarySchema(libraryId) }),
      ]);
    },
    characters,
    blocks,
    editingBlockId,
    setEditingBlockId,
    finishEditingBlock,
    isBusy,
    canUndo: !isBusy && historyPast.length > 0,
    canRedo: !isBusy && historyFuture.length > 0,
    insertAfterBlock: queuedInsertAfterBlock,
    insertSourceBlock: queuedInsertSourceBlock,
    rollbackSourceInsert: queuedRollbackSourceInsert,
    saveSourceBlock: queuedSaveSourceBlock,
    deleteSourceBlock: queuedDeleteSourceBlock,
    convertSourceBlock: queuedConvertSourceBlock,
    changeBlockSpeaker: queuedChangeBlockSpeaker,
    changeSpeakerSide: queuedChangeSpeakerSide,
    saveBlock: queuedSaveBlock,
    deleteBlock: queuedDeleteBlock,
    reorderBlock: queuedReorderBlock,
    undo: queuedUndo,
    redo: queuedRedo,
  };
}
