/** @jest-environment jsdom */

import React from 'react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AssetRow } from '@/lib/types/libraryAssets';
import { queryKeys } from '@/lib/utils/queryKeys';
import { buildScriptConversationItems } from '@/lib/script-system/scriptConversationModel';
import { listScriptSourceBlocks } from '@/lib/script-system/scriptDocumentBlocks';
import { applyScriptDialogueCommand } from '@/lib/script-system/scriptDialogueDocumentSync';
import { syncScriptDialogueDocumentWithConflictRetry } from '@/lib/script-system/scriptDialogueDocumentSyncClient';
import { ScriptDialogueView } from './ScriptDialogueView';
import { useScriptConversationEditor } from './useScriptConversationEditor';
import { useScriptDialogueEditor } from './useScriptDialogueEditor';

jest.mock('@/lib/services/libraryAssetsService', () => ({
  createAsset: jest.fn(),
  deleteAssets: jest.fn(),
  normalizeRowIndices: jest.fn(),
  shiftRowIndices: jest.fn(),
  updateAsset: jest.fn(),
}));

jest.mock('@/lib/utils/toast', () => ({
  showErrorToast: jest.fn(),
}));

jest.mock('@/lib/script-system/scriptDialogueDocumentSyncClient', () => ({
  syncScriptDialogueDocumentWithConflictRetry: jest.fn(),
}));

if (!globalThis.structuredClone) {
  Object.defineProperty(globalThis, 'structuredClone', {
    configurable: true,
    value: <Value,>(value: Value): Value => JSON.parse(JSON.stringify(value)) as Value,
  });
}

let queryClient: QueryClient;

afterEach(() => {
  cleanup();
  queryClient?.clear();
  jest.resetAllMocks();
});

describe('Script dialogue source-insert history integration', () => {
  it('undoes only the flushed inline insertion and preserves both entries across repeated undo and redo', async () => {
    const libraryId = 'history-script';
    const baseId = '11111111-1111-4111-8111-111111111111';
    const savedId = '22222222-2222-4222-8222-222222222222';
    const fields = { typeKey: 'type', nameKey: 'name', contentKey: 'content' };
    const supabase = {} as SupabaseClient;
    const sourceToken = { epoch: 1, revision: 1 };
    let revision = sourceToken.revision;
    let markdown = `<BlockAnchor id="${baseId}" />*Base narration.*`;
    const sourceBlocks = () => listScriptSourceBlocks(markdown).map((block) => ({
      id: block.blockId,
      text: block.text,
    }));
    const persistedRows = (): AssetRow[] => sourceBlocks().map((block, index) => ({
      id: block.id,
      libraryId,
      name: 'Narrator',
      rowIndex: index + 1,
      propertyValues: { type: '3', name: 'Narrator', content: block.text },
    }));
    const sync = jest.mocked(syncScriptDialogueDocumentWithConflictRetry);
    sync.mockImplementation(async ({ command }) => {
      const transformed = applyScriptDialogueCommand(markdown, command);
      markdown = transformed.markdown;
      revision += 1;
      return {
        state: { markdown, token: { epoch: 1, revision } },
        updatedLibraryIds: [libraryId],
        changedBlockIds: transformed.changedBlockIds,
      };
    });

    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const dialogueEditorRef = React.createRef<ReturnType<typeof useScriptDialogueEditor>>();

    function HistoryHarness() {
      const { data: rows } = useQuery({
        queryKey: queryKeys.libraryAssets(libraryId),
        queryFn: async () => persistedRows(),
        initialData: persistedRows,
      });
      const dialogueEditor = useScriptDialogueEditor({
        supabase,
        libraryId,
        rows,
        selectedRows: rows,
        fields,
        projectId: 'history-project',
        sourceDocumentId: 'history-document',
        sourceToken,
      });
      React.useImperativeHandle(dialogueEditorRef, () => dialogueEditor);
      const items = buildScriptConversationItems(rows, fields);
      const editor = useScriptConversationEditor({
        projectId: 'history-project',
        libraryId,
        items,
        dialogueEditor,
      });
      return <ScriptDialogueView items={items} characters={dialogueEditor.characters} editor={editor} />;
    }

    render(
      <QueryClientProvider client={queryClient}>
        <HistoryHarness />
      </QueryClientProvider>,
    );

    await act(async () => {
      expect(await dialogueEditorRef.current!.insertSourceBlock({
        kind: 'narration',
        text: 'Saved A.',
        afterText: 'Base narration.',
        sourceBlockId: savedId,
      })).toBe(true);
    });
    await screen.findByText('Saved A.');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(false));
    expect(sourceBlocks()).toEqual([
      { id: baseId, text: 'Base narration.' },
      { id: savedId, text: 'Saved A.' },
    ]);

    const savedRow = screen.getByText('Saved A.').closest('section');
    expect(savedRow).not.toBeNull();
    fireEvent.click(within(savedRow!).getByRole('button', { name: 'Insert below narration' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Narration' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'New narration below narration' }), {
      target: { value: 'Draft B.' },
    });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(markdown).not.toContain('Draft B.');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await waitFor(() => expect(sync).toHaveBeenCalledTimes(3));
    const draftInsert = sync.mock.calls[1][0].command;
    expect(draftInsert).toMatchObject({ type: 'insert', text: '*Draft B.*', afterText: 'Saved A.' });
    if (draftInsert.type !== 'insert') throw new Error('Expected the inline draft to be inserted before undo.');
    const draftId = draftInsert.blockId;
    expect(draftId).not.toBe(savedId);
    expect(sync.mock.calls[2][0].command).toEqual({
      type: 'delete',
      blockId: draftId,
      previousTexts: ['*Draft B.*'],
    });

    const baseBlocks = [{ id: baseId, text: 'Base narration.' }];
    const savedBlocks = [...baseBlocks, { id: savedId, text: 'Saved A.' }];
    const allBlocks = [...savedBlocks, { id: draftId, text: 'Draft B.' }];
    await waitFor(() => {
      expect(sourceBlocks()).toEqual(savedBlocks);
      expect(screen.queryByText('Saved A.')).not.toBeNull();
      expect(screen.queryByText('Draft B.')).toBeNull();
      expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(false);
      expect((screen.getByRole('button', { name: 'Redo' }) as HTMLButtonElement).disabled).toBe(false);
    });

    const clickHistory = async (
      action: 'Undo' | 'Redo',
      expectedBlocks: { id: string; text: string }[],
      canUndo: boolean,
      canRedo: boolean,
    ) => {
      expect((screen.getByRole('button', { name: action }) as HTMLButtonElement).disabled).toBe(false);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: action }));
      });
      await waitFor(() => {
        expect(sourceBlocks()).toEqual(expectedBlocks);
        expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(!canUndo);
        expect((screen.getByRole('button', { name: 'Redo' }) as HTMLButtonElement).disabled).toBe(!canRedo);
        expect(screen.queryByRole('dialog', { name: 'Insert below narration' })).toBeNull();
        for (const block of allBlocks) {
          expect(screen.queryByText(block.text) !== null).toBe(expectedBlocks.some((expected) => expected.id === block.id));
        }
      });
    };

    for (let cycle = 0; cycle < 2; cycle += 1) {
      await clickHistory('Redo', allBlocks, true, false);
      await clickHistory('Undo', savedBlocks, true, true);
    }
    await clickHistory('Undo', baseBlocks, false, true);
    await clickHistory('Redo', savedBlocks, true, true);
    await clickHistory('Redo', allBlocks, true, false);
    expect(sync.mock.calls.map(([input]) => ({ type: input.command.type, blockId: 'blockId' in input.command ? input.command.blockId : undefined }))).toEqual([
      { type: 'insert', blockId: savedId },
      { type: 'insert', blockId: draftId },
      { type: 'delete', blockId: draftId },
      { type: 'insert', blockId: draftId },
      { type: 'delete', blockId: draftId },
      { type: 'insert', blockId: draftId },
      { type: 'delete', blockId: draftId },
      { type: 'delete', blockId: savedId },
      { type: 'insert', blockId: savedId },
      { type: 'insert', blockId: draftId },
    ]);
  });
});
