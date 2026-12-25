/** @jest-environment jsdom */

import React, { type PropsWithChildren } from 'react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AssetRow } from '@/lib/types/libraryAssets';

jest.mock('@/lib/services/libraryAssetsService', () => ({
  createAsset: jest.fn(),
  deleteAssets: jest.fn(),
  normalizeRowIndices: jest.fn(),
  shiftRowIndices: jest.fn(),
  updateAsset: jest.fn(async () => undefined),
}));
jest.mock('@/lib/utils/toast', () => ({
  showErrorToast: jest.fn(),
}));
jest.mock('@/lib/script-system/scriptDialogueDocumentSyncClient', () => ({
  syncScriptDialogueDocumentWithConflictRetry: jest.fn(async (input: unknown) => ({
    state: { markdown: '', token: { epoch: 1, revision: 2 } },
    updatedLibraryIds: ['current-script'],
    input,
  })),
}));

import {
  createSerializedCommandQueue,
  invalidateSynchronizedLibraryQueries,
  persistSourceBeforeDialogueRows,
  resolveEditingBlockAfterFinish,
  useScriptDialogueEditor,
} from './useScriptDialogueEditor';
import { queryKeys } from '@/lib/utils/queryKeys';
import { syncScriptDialogueDocumentWithConflictRetry } from '@/lib/script-system/scriptDialogueDocumentSyncClient';
import { applyScriptDialogueCommand } from '@/lib/script-system/scriptDialogueDocumentSync';
import { listScriptSourceBlocks } from '@/lib/script-system/scriptDocumentBlocks';

if (!globalThis.structuredClone) {
  Object.defineProperty(globalThis, 'structuredClone', {
    configurable: true,
    value: <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T,
  });
}

afterEach(() => {
  jest.clearAllMocks();
  const sync = syncScriptDialogueDocumentWithConflictRetry as jest.MockedFunction<
    typeof syncScriptDialogueDocumentWithConflictRetry
  >;
  sync.mockReset();
  sync.mockImplementation(async (input) => ({
    state: { markdown: '', token: { epoch: 1, revision: 2 } },
    updatedLibraryIds: ['current-script'],
    input,
  } as never));
});

function row(id: string, type: string, speaker: string): AssetRow {
  return {
    id,
    libraryId: 'current-script',
    name: speaker,
    propertyValues: { type, name: speaker, content: id },
  };
}

function queryWrapper(queryClient: QueryClient) {
  return function QueryWrapper({ children }: PropsWithChildren) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  };
}

describe('useScriptDialogueEditor character side', () => {
  it('undoes and redoes an expression edit using the canonical command returned by the server', async () => {
    const rows = [{ ...row('speech', '2', 'Rain'), propertyValues: { type: '2', name: 'Rain', content: 'Laughs\nHello' } }];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    let markdown = '<BlockAnchor id="77777777-7777-4777-8777-777777777777" />Rain（Laughs）：Hello';
    let firstSave = true;
    const sync = jest.mocked(syncScriptDialogueDocumentWithConflictRetry);
    sync.mockImplementation(async (input) => {
      const appliedCommand = firstSave ? {
        type: 'edit' as const, role: 'action' as const, blockId: 'speech',
        previousText: 'Laughs', previousDialogue: 'Hello', nextText: 'Waves', speaker: 'Rain', dialogue: 'Hello',
      } : input.command;
      const normalized = firstSave;
      firstSave = false;
      markdown = applyScriptDialogueCommand(markdown, appliedCommand).markdown;
      return {
        state: { markdown, token: { epoch: 1, revision: 2 } },
        updatedLibraryIds: ['current-script'],
        ...(normalized ? { appliedCommand } : {}),
      };
    });
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: {} as SupabaseClient, libraryId: 'current-script', rows, selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      projectId: 'project', sourceDocumentId: 'document', sourceToken: { epoch: 1, revision: 1 },
    }), { wrapper: queryWrapper(queryClient) });

    await act(async () => { expect(await result.current.saveBlock('speech', { action: 'Waves', dialogue: 'Laughs\nHello' })).toBe(true); });
    expect(listScriptSourceBlocks(markdown)[0].text).toBe('Rain（Waves）：Hello');
    await act(async () => { expect(await result.current.undo()).toBe(true); });
    expect(listScriptSourceBlocks(markdown)[0].text).toBe('Rain（Laughs）：Hello');
    await act(async () => { expect(await result.current.redo()).toBe(true); });
    expect(listScriptSourceBlocks(markdown)[0].text).toBe('Rain（Waves）：Hello');
  });

  it('switches to a newly created character without existing dialogue and preserves undo/redo', async () => {
    const rows = [row('hero-speech', '2', 'Hero')];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    const { updateAsset } = jest.requireMock('@/lib/services/libraryAssetsService') as { updateAsset: jest.Mock };
    updateAsset.mockClear();
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: {} as SupabaseClient, libraryId: 'current-script', rows, selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
    }), { wrapper: queryWrapper(queryClient) });

    await act(async () => { expect(await result.current.changeBlockSpeaker('hero-speech', 'Ivo')).toBe(true); });
    expect(updateAsset).toHaveBeenNthCalledWith(1, expect.anything(), 'hero-speech', 'Ivo', expect.objectContaining({ name: 'Ivo', type: '2' }));
    await act(async () => { expect(await result.current.undo()).toBe(true); });
    expect(updateAsset).toHaveBeenNthCalledWith(2, expect.anything(), 'hero-speech', 'Hero', expect.objectContaining({ name: 'Hero', type: '2' }));
    await act(async () => { expect(await result.current.redo()).toBe(true); });
    expect(updateAsset).toHaveBeenNthCalledWith(3, expect.anything(), 'hero-speech', 'Ivo', expect.objectContaining({ name: 'Ivo', type: '2' }));
  });

  it('persists and previews one speaker side across the current Script only', async () => {
    const rows = [
      row('hero-speech-a', '2', 'Hero'),
      row('hero-action', '3', 'Hero'),
      row('hero-speech-b', '2', 'Hero'),
      row('rival-speech', '2', 'Rival'),
    ];
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const mutationEvents: string[] = [];
    const cancelQueries = jest.spyOn(queryClient, 'cancelQueries').mockImplementation(async () => {
      mutationEvents.push('cancel');
    });
    const rpc = jest.fn(async (_functionName: string, _params: Record<string, unknown>) => ({
      ...(() => { mutationEvents.push('rpc'); return {}; })(),
      data: ['hero-speech-a', 'hero-speech-b'],
      error: null,
    }));
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: { rpc } as unknown as SupabaseClient,
      libraryId: 'current-script',
      rows,
      selectedRows: rows.slice(0, 2),
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
    }), { wrapper: queryWrapper(queryClient) });
    await act(async () => {
      await expect(result.current.changeSpeakerSide('Hero', 'right')).resolves.toBe(true);
    });

    const cachedRows = queryClient.getQueryData<AssetRow[]>(
      queryKeys.libraryAssets('current-script'),
    );
    expect(cachedRows?.map((item) => [item.id, item.propertyValues.type])).toEqual([
      ['hero-speech-a', '1'],
      ['hero-action', '3'],
      ['hero-speech-b', '1'],
      ['rival-speech', '2'],
    ]);
    expect(rpc).toHaveBeenCalledWith('set_script_dialogue_speaker_side', {
      p_library_id: 'current-script',
      p_speaker: 'Hero',
      p_speech_type: '1',
      p_type_field_id: 'type',
      p_name_field_id: 'name',
    });
    expect(cancelQueries).toHaveBeenCalledWith({
      queryKey: queryKeys.libraryAssets('current-script'),
    });
    expect(mutationEvents).toEqual(['cancel', 'rpc']);
    const { updateAsset } = jest.requireMock('@/lib/services/libraryAssetsService') as {
      updateAsset: jest.Mock;
    };
    expect(updateAsset).not.toHaveBeenCalled();
  });

  it('rolls back only the optimistic side when persistence fails', async () => {
    const rows = [
      row('hero-speech', '2', 'Hero'),
      row('rival-speech', '2', 'Rival'),
    ];
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    let rejectRpc: ((reason: Error) => void) | undefined;
    const rpc = jest.fn(() => new Promise<never>((_resolve, reject) => {
      rejectRpc = reject;
    }));
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: { rpc } as unknown as SupabaseClient,
      libraryId: 'current-script',
      rows,
      selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
    }), { wrapper: queryWrapper(queryClient) });

    let pending!: Promise<boolean>;
    await act(async () => {
      pending = result.current.changeSpeakerSide('Hero', 'right');
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    queryClient.setQueryData<AssetRow[]>(
      queryKeys.libraryAssets('current-script'),
      (current = []) => current.map((item) => item.id === 'hero-speech'
        ? {
          ...item,
          propertyValues: { ...item.propertyValues, content: 'edited while saving' },
        }
        : item),
    );

    rejectRpc?.(new Error('rpc failed'));
    await act(async () => {
      await expect(pending).resolves.toBe(false);
    });

    const cachedRows = queryClient.getQueryData<AssetRow[]>(
      queryKeys.libraryAssets('current-script'),
    );
    expect(cachedRows?.map((item) => [
      item.id,
      item.propertyValues.type,
      item.propertyValues.content,
    ])).toEqual([
      ['hero-speech', '2', 'edited while saving'],
      ['rival-speech', '2', 'rival-speech'],
    ]);
    consoleError.mockRestore();
  });

  it('uses the speaker-side RPC for undo and redo without overwriting later content edits', async () => {
    const rows = [row('hero-speech', '2', 'Hero')];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const rpc = jest.fn(async (_functionName: string, _params: Record<string, unknown>) => ({
      data: ['hero-speech'],
      error: null,
    }));
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: { rpc } as unknown as SupabaseClient,
      libraryId: 'current-script',
      rows,
      selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
    }), { wrapper: queryWrapper(queryClient) });

    await act(async () => {
      await result.current.changeSpeakerSide('Hero', 'right');
    });
    queryClient.setQueryData<AssetRow[]>(queryKeys.libraryAssets('current-script'), (current = []) => (
      current.map((item) => ({
        ...item,
        propertyValues: { ...item.propertyValues, content: 'edited after side change' },
      }))
    ));
    await act(async () => {
      await result.current.undo();
    });
    await act(async () => {
      await result.current.redo();
    });

    expect(rpc).toHaveBeenNthCalledWith(2, 'set_script_dialogue_speaker_side', expect.objectContaining({
      p_speaker: 'Hero',
      p_speech_type: '2',
    }));
    expect(rpc).toHaveBeenNthCalledWith(3, 'set_script_dialogue_speaker_side', expect.objectContaining({
      p_speaker: 'Hero',
      p_speech_type: '1',
    }));
    const { updateAsset } = jest.requireMock('@/lib/services/libraryAssetsService') as {
      updateAsset: jest.Mock;
    };
    expect(updateAsset).not.toHaveBeenCalled();
  });

  it('undoes and redoes a block character change without using the speaker-side RPC', async () => {
    const rows = [
      row('hero-speech', '2', 'Hero'),
      row('rival-speech', '1', 'Rival'),
    ];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const rpc = jest.fn(async (_functionName: string, _params: Record<string, unknown>) => ({
      data: [],
      error: null,
    }));
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    const { updateAsset } = jest.requireMock('@/lib/services/libraryAssetsService') as {
      updateAsset: jest.Mock;
    };
    updateAsset.mockClear();
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: { rpc } as unknown as SupabaseClient,
      libraryId: 'current-script',
      rows,
      selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
    }), { wrapper: queryWrapper(queryClient) });

    await act(async () => {
      await result.current.changeBlockSpeaker('hero-speech', 'Rival');
    });
    await act(async () => {
      await result.current.undo();
    });
    await act(async () => {
      await result.current.redo();
    });

    expect(rpc).not.toHaveBeenCalled();
    expect(updateAsset).toHaveBeenNthCalledWith(2, expect.anything(), 'hero-speech', 'Hero', expect.objectContaining({
      name: 'Hero',
      type: '2',
    }));
    expect(updateAsset).toHaveBeenNthCalledWith(3, expect.anything(), 'hero-speech', 'Rival', expect.objectContaining({
      name: 'Rival',
      type: '1',
    }));
  });
});

describe('useScriptDialogueEditor source-backed insertion', () => {
  it('preserves an explicit scene insertion position through save, undo, and redo', async () => {
    const existingId = '11111111-1111-4111-8111-111111111111';
    const insertedId = '22222222-2222-4222-8222-222222222222';
    const rows = [row(existingId, '2', 'Hero')];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const sync = syncScriptDialogueDocumentWithConflictRetry as jest.MockedFunction<typeof syncScriptDialogueDocumentWithConflictRetry>;
    let markdown = `**Harbor**\n\n<BlockAnchor id="${existingId}" />Hero：${existingId}`;
    sync.mockImplementation(async (input) => {
      const transformed = applyScriptDialogueCommand(markdown, input.command);
      markdown = transformed.markdown;
      return { state: { markdown, token: { epoch: 1, revision: 2 } }, updatedLibraryIds: ['current-script'], changedBlockIds: transformed.changedBlockIds };
    });
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: {} as SupabaseClient, libraryId: 'current-script', rows, selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      projectId: 'project-1', sourceDocumentId: 'document-1', sourceToken: { epoch: 1, revision: 1 },
    }), { wrapper: queryWrapper(queryClient) });

    await act(async () => {
      expect(await result.current.insertAfterBlock(null, 'Hero', { action: '', dialogue: 'New line.' }, {
        sourceBlockId: insertedId, afterText: 'Harbor', beforeText: `Hero：${existingId}`,
      })).toBe(true);
    });
    expect(markdown.indexOf('Harbor')).toBeLessThan(markdown.indexOf('New line.'));
    expect(markdown.indexOf('New line.')).toBeLessThan(markdown.indexOf(`Hero：${existingId}`));
    await act(async () => { expect(await result.current.undo()).toBe(true); });
    expect(markdown).not.toContain('New line.');
    await act(async () => { expect(await result.current.redo()).toBe(true); });
    expect(markdown.indexOf('New line.')).toBeLessThan(markdown.indexOf(`Hero：${existingId}`));
  });

  it('removes a compensated split tail and its insert history', async () => {
    const existingId = '11111111-1111-4111-8111-111111111111';
    const tailId = '22222222-2222-4222-8222-222222222222';
    const rows = [row(existingId, '2', 'Hero')];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    const sync = syncScriptDialogueDocumentWithConflictRetry as jest.MockedFunction<
      typeof syncScriptDialogueDocumentWithConflictRetry
    >;
    let markdown = `<BlockAnchor id="${existingId}" />Hero：${existingId}`;
    sync.mockReset();
    sync.mockImplementation(async (input) => {
      const transformed = applyScriptDialogueCommand(markdown, input.command);
      markdown = transformed.markdown;
      return {
        state: { markdown, token: { epoch: 1, revision: 2 } },
        updatedLibraryIds: ['current-script'],
        changedBlockIds: transformed.changedBlockIds,
      };
    });
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: {} as SupabaseClient,
      libraryId: 'current-script',
      rows,
      selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      projectId: 'project-1',
      sourceDocumentId: 'document-1',
      sourceToken: { epoch: 1, revision: 1 },
    }), { wrapper: queryWrapper(queryClient) });

    await act(async () => {
      await expect(result.current.insertAfterBlock(existingId, 'Hero', {
        action: '', dialogue: 'here.',
      }, { sourceBlockId: tailId })).resolves.toBe(true);
    });
    expect(result.current.canUndo).toBe(true);
    await act(async () => {
      await expect(result.current.rollbackSourceInsert({
        blockId: tailId,
        sourceText: 'Hero：here.',
        synchronizeOriginScript: true,
      })).resolves.toBe(true);
    });

    expect(markdown).toContain(`<BlockAnchor id="${existingId}" />Hero：${existingId}`);
    expect(markdown).not.toContain(tailId);
    expect(result.current.canUndo).toBe(false);
    expect(sync.mock.calls[1][0]).toMatchObject({
      synchronizeOriginScript: true,
      command: { type: 'delete', blockId: tailId, previousTexts: ['Hero：here.'] },
    });
  });

  it.each(['scene', 'dialogue'] as const)('waits for saved branch metadata before completing a %s insertion', async (kind) => {
    const rows = [row('11111111-1111-4111-8111-111111111111', '2', 'Hero')];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    let releaseLibraryRefresh!: () => void;
    const libraryRefresh = new Promise<void>((resolve) => { releaseLibraryRefresh = resolve; });
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries').mockImplementation(async (options) => {
      if (options?.queryKey?.[0] === 'library') await libraryRefresh;
    });
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: {} as SupabaseClient,
      libraryId: 'current-script', rows, selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      projectId: 'project-1', sourceDocumentId: 'document-1', sourceToken: { epoch: 1, revision: 1 },
    }), { wrapper: queryWrapper(queryClient) });
    let completed = false;
    let pending: Promise<boolean> | undefined;
    try {
      await act(async () => {
        const insertion = kind === 'scene'
          ? result.current.insertSourceBlock({ kind: 'scene', text: 'Upper hall' })
          : result.current.insertAfterBlock(rows[0].id, 'Hero', { action: '', dialogue: 'A new line.' });
        pending = insertion.then((saved) => { completed = saved; return saved; });
      });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.library('current-script'), refetchType: 'all' });
      expect(completed).toBe(false);
      expect(result.current.isBusy).toBe(true);
    } finally {
      await act(async () => { releaseLibraryRefresh(); await pending; });
      invalidate.mockRestore();
      queryClient.clear();
    }
    expect(completed).toBe(true);
  });

  it('inserts scene and narration source blocks through document synchronization', async () => {
    const rows = [row('11111111-1111-4111-8111-111111111111', '2', 'Hero')];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: {} as SupabaseClient,
      libraryId: 'current-script',
      rows,
      selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      projectId: 'project-1',
      sourceDocumentId: 'document-1',
      sourceToken: { epoch: 1, revision: 1 },
    }), { wrapper: queryWrapper(queryClient) });

    await act(async () => {
      await expect(result.current.insertSourceBlock({
        kind: 'scene', text: 'Upper hall', afterText: 'Hero：11111111-1111-4111-8111-111111111111',
      })).resolves.toBe(true);
      await expect(result.current.insertSourceBlock({
        kind: 'narration', text: 'A bell rings.',
      })).resolves.toBe(true);
    });

    expect(syncScriptDialogueDocumentWithConflictRetry).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        command: expect.objectContaining({
          type: 'insert', text: '**Upper hall**',
          afterText: 'Hero：11111111-1111-4111-8111-111111111111',
        }),
      }),
      expect.any(Function),
    );
    expect(syncScriptDialogueDocumentWithConflictRetry).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        command: expect.objectContaining({ type: 'insert', text: '*A bell rings.*' }),
      }),
      expect.any(Function),
    );
  });

  it('round-trips a source-backed dialogue insert through undo and redo without row divergence', async () => {
    const rows = [row('11111111-1111-4111-8111-111111111111', '2', 'Hero')];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    const rpc = jest.fn();
    const sync = syncScriptDialogueDocumentWithConflictRetry as jest.MockedFunction<
      typeof syncScriptDialogueDocumentWithConflictRetry
    >;
    sync.mockClear();
    const assets = jest.requireMock('@/lib/services/libraryAssetsService') as {
      updateAsset: jest.Mock;
      deleteAssets: jest.Mock;
      createAsset: jest.Mock;
    };
    assets.updateAsset.mockClear();
    assets.deleteAssets.mockClear();
    assets.createAsset.mockClear();
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: { rpc } as unknown as SupabaseClient,
      libraryId: 'current-script',
      rows,
      selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      projectId: 'project-1',
      sourceDocumentId: 'document-1',
      sourceToken: { epoch: 1, revision: 1 },
    }), { wrapper: queryWrapper(queryClient) });

    await act(async () => {
      await expect(result.current.insertAfterBlock(null, 'Hero', {
        action: '', dialogue: 'Meet me at dawn.',
      })).resolves.toBe(true);
    });
    await act(async () => {
      await expect(result.current.undo()).resolves.toBe(true);
    });
    await act(async () => {
      await expect(result.current.redo()).resolves.toBe(true);
    });

    expect(sync).toHaveBeenCalledTimes(3);
    const insertCommand = sync.mock.calls[0][0].command;
    expect(insertCommand).toMatchObject({
      type: 'insert',
      text: 'Hero：Meet me at dawn.',
      afterText: 'Hero：11111111-1111-4111-8111-111111111111',
    });
    expect(sync.mock.calls[0][0]).toMatchObject({ synchronizeOriginScript: true });
    expect(sync.mock.calls[1][0]).toMatchObject({
      synchronizeOriginScript: true,
      command: {
        type: 'delete',
        blockId: (insertCommand as { blockId: string }).blockId,
        previousTexts: ['Hero：Meet me at dawn.'],
      },
    });
    expect(sync.mock.calls[2][0]).toMatchObject({
      synchronizeOriginScript: true,
      command: insertCommand,
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(assets.updateAsset).not.toHaveBeenCalled();
    expect(assets.deleteAssets).not.toHaveBeenCalled();
    expect(assets.createAsset).not.toHaveBeenCalled();
  });

  it('edits and deletes a scene through atomic origin synchronization', async () => {
    const rows = [row('22222222-2222-4222-8222-222222222222', '4', 'Speaker')];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    const sync = syncScriptDialogueDocumentWithConflictRetry as jest.MockedFunction<
      typeof syncScriptDialogueDocumentWithConflictRetry
    >;
    sync.mockClear();
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: {} as SupabaseClient,
      libraryId: 'current-script',
      rows,
      selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      projectId: 'project-1',
      sourceDocumentId: 'document-1',
      sourceToken: { epoch: 1, revision: 1 },
    }), { wrapper: queryWrapper(queryClient) });

    await act(async () => {
      await expect(result.current.saveSourceBlock({
        blockId: rows[0].id,
        previousText: 'Moonlit dock',
        nextText: 'Upper hall',
      })).resolves.toBe(true);
      await expect(result.current.deleteSourceBlock({
        blockId: rows[0].id,
        sourceText: 'Upper hall',
      })).resolves.toBe(true);
    });
    await act(async () => {
      await expect(result.current.undo()).resolves.toBe(true);
    });

    expect(sync.mock.calls[0][0]).toMatchObject({
      synchronizeOriginScript: true,
      command: {
        type: 'edit', role: 'narration', blockId: rows[0].id,
        previousText: 'Moonlit dock', nextText: 'Upper hall',
      },
    });
    expect(sync.mock.calls[1][0]).toMatchObject({
      synchronizeOriginScript: true,
      command: {
        type: 'delete', blockId: rows[0].id, previousTexts: ['Upper hall'],
      },
    });
    expect(sync.mock.calls[2][0]).toMatchObject({
      synchronizeOriginScript: true,
      command: {
        type: 'insert',
        blockId: rows[0].id,
        text: '**Upper hall**',
        speechType: '4',
        derivedContent: rows[0].id,
      },
    });
  });

  it('restores a deleted scene with the same source block id and anchors on undo', async () => {
    const sceneId = '22222222-2222-4222-8222-222222222222';
    const rows = [row(sceneId, '4', 'Speaker')];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    const sync = syncScriptDialogueDocumentWithConflictRetry as jest.MockedFunction<
      typeof syncScriptDialogueDocumentWithConflictRetry
    >;
    sync.mockClear();
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: {} as SupabaseClient,
      libraryId: 'current-script',
      rows,
      selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      projectId: 'project-1',
      sourceDocumentId: 'document-1',
      sourceToken: { epoch: 1, revision: 1 },
    }), { wrapper: queryWrapper(queryClient) });

    await act(async () => {
      await expect((result.current.deleteSourceBlock as (input: {
        blockId: string;
        sourceText: string;
        beforeText?: string;
      }) => Promise<boolean>)({
        blockId: sceneId,
        sourceText: 'Moonlit dock',
        beforeText: 'Mara：Wait here.',
      })).resolves.toBe(true);
    });
    await act(async () => {
      await expect(result.current.undo()).resolves.toBe(true);
    });
    await act(async () => {
      await expect(result.current.redo()).resolves.toBe(true);
    });

    expect(sync.mock.calls[0][0]).toMatchObject({
      synchronizeOriginScript: true,
      command: { type: 'delete', blockId: sceneId, previousTexts: ['Moonlit dock'] },
    });
    expect(sync.mock.calls[1][0]).toMatchObject({
      synchronizeOriginScript: true,
      command: {
        type: 'insert',
        blockId: sceneId,
        text: '**Moonlit dock**',
        beforeText: 'Mara：Wait here.',
        speechType: '4',
        derivedContent: sceneId,
      },
    });
    expect(sync.mock.calls[2][0]).toMatchObject({
      synchronizeOriginScript: true,
      command: { type: 'delete', blockId: sceneId, previousTexts: ['Moonlit dock'] },
    });
  });

  it('round-trips dialogue-to-narration conversion on the stable source block', async () => {
    const actionId = '11111111-1111-4111-8111-111111111111';
    const speechId = '22222222-2222-4222-8222-222222222222';
    const rows = [row(actionId, '3', 'Hero'), row(speechId, '2', 'Hero')];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    const sync = syncScriptDialogueDocumentWithConflictRetry as jest.MockedFunction<
      typeof syncScriptDialogueDocumentWithConflictRetry
    >;
    sync.mockClear();
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: {} as SupabaseClient,
      libraryId: 'current-script',
      rows,
      selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      projectId: 'project-1',
      sourceDocumentId: 'document-1',
      sourceToken: { epoch: 1, revision: 1 },
    }), { wrapper: queryWrapper(queryClient) });

    await act(async () => {
      await expect(result.current.convertSourceBlock({
        blockId: speechId,
        previousText: `Hero（${actionId}）：${speechId}`,
        text: speechId,
        previousKind: 'dialogue',
        nextKind: 'narration',
        previousSpeaker: 'Hero',
        previousSpeechType: '2',
      })).resolves.toBe(true);
    });
    await act(async () => {
      await expect(result.current.undo()).resolves.toBe(true);
    });
    await act(async () => {
      await expect(result.current.redo()).resolves.toBe(true);
    });

    expect(sync.mock.calls[0][0]).toMatchObject({
      synchronizeOriginScript: true,
      command: {
        type: 'edit',
        blockId: speechId,
        previousText: `Hero（${actionId}）：${speechId}`,
        nextText: speechId,
        sourceFormat: 'emphasis',
        speechType: '3',
        speaker: 'Narrator',
      },
    });
    expect(sync.mock.calls[1][0]).toMatchObject({
      synchronizeOriginScript: true,
      command: {
        type: 'edit',
        blockId: speechId,
        previousText: speechId,
        nextText: `Hero（${actionId}）：${speechId}`,
        sourceFormat: 'plain',
        speechType: '2',
        speaker: 'Hero',
      },
    });
    expect(sync.mock.calls[2][0]).toMatchObject({
      synchronizeOriginScript: true,
      command: sync.mock.calls[0][0].command,
    });
  });

  it('records a legacy source cue for exact conversion undo and redo', async () => {
    const actionId = '11111111-1111-4111-8111-111111111111';
    const speechId = '22222222-2222-4222-8222-222222222222';
    const rows = [row(actionId, '3', 'Hero'), row(speechId, '2', 'Hero')];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.libraryAssets('current-script'), rows);
    const sync = syncScriptDialogueDocumentWithConflictRetry as jest.MockedFunction<
      typeof syncScriptDialogueDocumentWithConflictRetry
    >;
    sync.mockReset();
    sync.mockResolvedValue({
      state: { markdown: '', token: { epoch: 1, revision: 2 } },
      updatedLibraryIds: ['current-script'],
      changedBlockIds: [actionId, speechId],
    } as never);
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: {} as SupabaseClient,
      libraryId: 'current-script',
      rows,
      selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      projectId: 'project-1',
      sourceDocumentId: 'document-1',
      sourceToken: { epoch: 1, revision: 1 },
    }), { wrapper: queryWrapper(queryClient) });

    await act(async () => {
      await expect((result.current.convertSourceBlock as (input: {
        blockId: string;
        previousText: string;
        text: string;
        previousKind: 'dialogue';
        nextKind: 'narration';
        previousSpeaker: string;
        previousSpeechType: '2';
        pairedCueBlockId: string;
        pairedCueText: string;
        pairedSpeechText: string;
      }) => Promise<boolean>)({
        blockId: speechId,
        previousText: 'Hero（waits）：Hello',
        text: 'Hello',
        previousKind: 'dialogue',
        nextKind: 'narration',
        previousSpeaker: 'Hero',
        previousSpeechType: '2',
        pairedCueBlockId: actionId,
        pairedCueText: 'waits',
        pairedSpeechText: 'Hero：Hello',
      })).resolves.toBe(true);
    });
    await act(async () => {
      await expect(result.current.undo()).resolves.toBe(true);
    });
    await act(async () => {
      await expect(result.current.redo()).resolves.toBe(true);
    });

    expect(sync.mock.calls[0][0].command).toMatchObject({
      pairedCueBlockId: actionId,
      pairedCueText: 'waits',
      pairedSpeechText: 'Hero：Hello',
    });
    expect(sync.mock.calls[1][0].command).toMatchObject({
      pairedCueBlockId: actionId,
      pairedCueText: 'waits',
      pairedSpeechText: 'Hero：Hello',
    });
    expect(sync.mock.calls[2][0].command).toEqual(sync.mock.calls[0][0].command);
  });
});

describe('createSerializedCommandQueue', () => {
  it('runs overlapping commands in invocation order', async () => {
    const pendingChanges: number[] = [];
    const enqueue = createSerializedCommandQueue((pending) => pendingChanges.push(pending));
    let finishFirst: (() => void) | undefined;
    const events: string[] = [];

    const first = enqueue(async () => {
      events.push('first:start');
      await new Promise<void>((resolve) => {
        finishFirst = resolve;
      });
      events.push('first:end');
      return true;
    });
    const second = enqueue(async () => {
      events.push('second');
      return true;
    });

    await Promise.resolve();
    expect(events).toEqual(['first:start']);
    expect(pendingChanges).toEqual([1, 2]);

    finishFirst?.();
    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);
    expect(events).toEqual(['first:start', 'first:end', 'second']);
    expect(pendingChanges).toEqual([1, 2, 1, 0]);
  });

  it('continues after a rejected command', async () => {
    const enqueue = createSerializedCommandQueue(jest.fn());
    const failure = new Error('save failed');

    await expect(enqueue(async () => { throw failure; })).rejects.toBe(failure);
    await expect(enqueue(async () => 'next')).resolves.toBe('next');
  });
});

describe('resolveEditingBlockAfterFinish', () => {
  it('closes only the block that actually finished saving', () => {
    expect(resolveEditingBlockAfterFinish('a', 'a')).toBeNull();
    expect(resolveEditingBlockAfterFinish('b', 'a')).toBe('b');
    expect(resolveEditingBlockAfterFinish(null, 'a')).toBeNull();
  });
});

describe('persistSourceBeforeDialogueRows', () => {
  it('does not write dialogue rows when source synchronization fails', async () => {
    const sourceError = new Error('source failed');
    const writeRows = jest.fn(async () => ['updated']);

    await expect(persistSourceBeforeDialogueRows(
      async () => { throw sourceError; },
      writeRows,
    )).rejects.toBe(sourceError);

    expect(writeRows).not.toHaveBeenCalled();
  });

  it('writes dialogue rows only after source synchronization succeeds', async () => {
    const events: string[] = [];

    await expect(persistSourceBeforeDialogueRows(
      async () => { events.push('source'); },
      async () => { events.push('rows'); return ['updated']; },
    )).resolves.toEqual(['updated']);

    expect(events).toEqual(['source', 'rows']);
  });
});

describe('invalidateSynchronizedLibraryQueries', () => {
  it('refetches updated Table assets even when their query is inactive', async () => {
    const invalidateQueries = jest.fn(async (_options: unknown) => undefined);
    const libraryId = 'table-id';

    await invalidateSynchronizedLibraryQueries(
      { invalidateQueries },
      [libraryId],
    );

    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: queryKeys.library(libraryId),
      refetchType: 'all',
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: queryKeys.libraryAssets(libraryId),
      refetchType: 'all',
    });
  });
});
