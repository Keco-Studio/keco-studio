/** @jest-environment jsdom */

import React, { type PropsWithChildren } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AssetRow } from '@/lib/types/libraryAssets';
import { queryKeys } from '@/lib/utils/queryKeys';

jest.mock('@/lib/services/libraryAssetsService', () => ({
  createAsset: jest.fn(), deleteAssets: jest.fn(), normalizeRowIndices: jest.fn(),
  shiftRowIndices: jest.fn(), updateAsset: jest.fn(),
}));
jest.mock('@/lib/utils/toast', () => ({ showErrorToast: jest.fn() }));
jest.mock('@/lib/script-system/scriptDialogueDocumentSyncClient', () => ({
  syncScriptDialogueDocumentWithConflictRetry: jest.fn(),
}));

import { useScriptDialogueEditor } from './useScriptDialogueEditor';
import { syncScriptDialogueDocumentWithConflictRetry } from '@/lib/script-system/scriptDialogueDocumentSyncClient';
import { applyScriptDialogueCommand } from '@/lib/script-system/scriptDialogueDocumentSync';

if (!globalThis.structuredClone) {
  Object.defineProperty(globalThis, 'structuredClone', {
    configurable: true,
    value: <Value,>(value: Value): Value => JSON.parse(JSON.stringify(value)) as Value,
  });
}

describe('source-backed dialogue atomic edits', () => {
  it('saves action creation and undo/redo through the source transaction, without a second row writer', async () => {
    const rowId = '44444444-4444-4444-8444-444444444444';
    const rows: AssetRow[] = [{
      id: rowId, libraryId: 'script', name: '林野', rowIndex: 1,
      propertyValues: { type: '1', name: '林野', content: '你好' },
    }];
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    cache.setQueryData(queryKeys.libraryAssets('script'), rows);
    let markdown = `<BlockAnchor id="${rowId}" />林野：你好`;
    const sync = jest.mocked(syncScriptDialogueDocumentWithConflictRetry);
    sync.mockImplementation(async input => {
      if (!input.synchronizeOriginScript) throw new Error('Script rows must be in the source transaction');
      markdown = applyScriptDialogueCommand(markdown, input.command).markdown;
      return { state: { markdown, token: { epoch: 1, revision: 2 } }, updatedLibraryIds: ['script'] } as Awaited<ReturnType<typeof sync>>;
    });
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={cache}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useScriptDialogueEditor({
      supabase: {} as SupabaseClient, libraryId: 'script', rows, selectedRows: rows,
      fields: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      projectId: 'project', sourceDocumentId: 'document', sourceToken: { epoch: 1, revision: 1 },
    }), { wrapper });

    await act(async () => { expect(await result.current.saveBlock(rowId, { action: '微笑', dialogue: '你好呀' })).toBe(true); });
    expect(markdown).toContain('你好呀');
    expect(markdown).toContain('微笑');
    await act(async () => { expect(await result.current.undo()).toBe(true); });
    expect(markdown).toContain('你好');
    expect(markdown).not.toContain('微笑');
    await act(async () => { expect(await result.current.redo()).toBe(true); });
    expect(markdown).toContain('你好呀');
    expect(markdown).toContain('微笑');
    const assets = jest.requireMock('@/lib/services/libraryAssetsService');
    expect(assets.createAsset).not.toHaveBeenCalled();
    expect(assets.updateAsset).not.toHaveBeenCalled();
    cache.clear();
  });
});
