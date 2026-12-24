/** @jest-environment jsdom */

import React, { type PropsWithChildren } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { ScriptConversationItem } from '@/lib/script-system/scriptConversationModel';
import { useScriptConversationEditor } from './useScriptConversationEditor';

function wrapper(queryClient: QueryClient) {
  return function QueryWrapper({ children }: PropsWithChildren) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

type DialogueEditorDouble = Parameters<typeof useScriptConversationEditor>[0]['dialogueEditor'];

function dialogueEditor(): DialogueEditorDouble {
  return {
    waitForIdle: jest.fn(async () => true),
    refreshAfterFlow: jest.fn(async () => undefined),
    insertSourceBlock: jest.fn(async () => true),
    rollbackSourceInsert: jest.fn(async (_input: Parameters<
      DialogueEditorDouble['rollbackSourceInsert']
    >[0]) => true),
    saveSourceBlock: jest.fn(async () => true),
    deleteSourceBlock: jest.fn(async () => true),
    convertSourceBlock: jest.fn(async () => true),
    insertAfterBlock: jest.fn(async () => true),
    saveBlock: jest.fn(async () => true),
    deleteBlock: jest.fn(async () => true),
    reorderBlock: jest.fn(async () => true),
    changeBlockSpeaker: jest.fn(async () => true),
    undo: jest.fn(async () => true),
    redo: jest.fn(async () => true),
    isBusy: false,
    canUndo: true,
    canRedo: true,
  };
}

const items: ScriptConversationItem[] = [
  {
    kind: 'dialogue',
    id: '11111111-1111-4111-8111-111111111111',
    speaker: 'Mara',
    action: 'waits',
    dialogue: 'Hello',
    speechType: '2',
    rowIds: ['11111111-1111-4111-8111-111111111111'],
  },
  {
    kind: 'choice',
    id: '11111111-1111-4111-8111-111111111111-choice',
    rowIds: ['11111111-1111-4111-8111-111111111111'],
    options: [{ index: 0, text: 'Stay', targetLabel: 'StayPath', commands: '' }],
  },
];

afterEach(() => {
  jest.restoreAllMocks();
  Reflect.deleteProperty(globalThis, 'fetch');
});

function mockFetch() {
  const value = jest.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value });
  return value;
}

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('useScriptConversationEditor', () => {
  it('removes an inserted split tail when shortening the original fails', async () => {
    const dialogue = dialogueEditor();
    const rollbackSourceInsert = jest.fn(async (_input: Parameters<
      DialogueEditorDouble['rollbackSourceInsert']
    >[0]) => true);
    Object.assign(dialogue, { rollbackSourceInsert });
    (dialogue.saveBlock as jest.MockedFunction<typeof dialogue.saveBlock>)
      .mockResolvedValueOnce(false);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useScriptConversationEditor({
      projectId: 'project-1',
      libraryId: 'library-1',
      items,
      dialogueEditor: dialogue,
    }), { wrapper: wrapper(queryClient) });

    await act(async () => {
      await expect((result.current as unknown as {
        split(itemId: string, before: string, after: string): Promise<boolean>;
      }).split(items[0].id, 'Wait', 'here.')).resolves.toBe(false);
    });

    expect(dialogue.insertAfterBlock).toHaveBeenCalledWith(
      items[0].id,
      'Mara',
      { action: '', dialogue: 'here.' },
      { sourceBlockId: expect.any(String) },
    );
    const sourceBlockId = (dialogue.insertAfterBlock as jest.MockedFunction<
      typeof dialogue.insertAfterBlock
    >).mock.calls[0]?.[3]?.sourceBlockId;
    expect(dialogue.saveBlock).toHaveBeenCalledWith(items[0].id, {
      action: 'waits',
      dialogue: 'Wait',
    });
    expect(rollbackSourceInsert).toHaveBeenCalledWith({
      blockId: sourceBlockId,
      sourceText: 'Mara：here.',
      synchronizeOriginScript: true,
    });
  });

  it('delegates dialogue mutations to the production dialogue editor', async () => {
    const dialogue = dialogueEditor();
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useScriptConversationEditor({
      projectId: 'project-1',
      libraryId: 'library-1',
      items,
      dialogueEditor: dialogue,
    }), { wrapper: wrapper(queryClient) });

    await act(async () => {
      await result.current.insert({ kind: 'dialogue', speaker: 'Mara', text: 'Meet me.' });
      await result.current.save(items[0].id, {
        kind: 'dialogue', speaker: 'Mara', action: 'waves', text: 'At dawn.',
      });
      await result.current.changeSpeaker(items[0].id, 'Ivo');
      await result.current.move(items[0].id, 1);
      await result.current.remove(items[0].id);
      await result.current.undo();
      await result.current.redo();
      await result.current.flush();
    });

    expect(dialogue.insertAfterBlock).toHaveBeenCalledWith(
      items[0].id,
      'Mara',
      { action: '', dialogue: 'Meet me.' },
    );
    expect(dialogue.saveBlock).toHaveBeenCalledWith(items[0].id, {
      action: 'waves', dialogue: 'At dawn.',
    });
    expect(dialogue.changeBlockSpeaker).toHaveBeenCalledWith(items[0].id, 'Ivo');
    expect(dialogue.reorderBlock).toHaveBeenCalledWith(0, 0);
    expect(dialogue.deleteBlock).toHaveBeenCalledWith(items[0].id);
    expect(dialogue.undo).toHaveBeenCalledTimes(1);
    expect(dialogue.redo).toHaveBeenCalledTimes(1);
    expect(dialogue.waitForIdle).toHaveBeenCalledTimes(1);
  });

  it('flushes dialogue then posts one choice edit against the latest fingerprint', async () => {
    const dialogue = dialogueEditor();
    const queryClient = new QueryClient();
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(response({
        rows: [
          { id: items[0].id, values: { Label: 'Start', Option0: 'Stay' } },
          { id: '22222222-2222-4222-8222-222222222222', values: { Label: 'LeavePath' } },
        ],
        fingerprint: 'a'.repeat(32),
        canEdit: true,
        diagnostics: [],
      }))
      .mockResolvedValueOnce(response({ saved: true }));
    const { result } = renderHook(() => useScriptConversationEditor({
      projectId: 'project-1',
      libraryId: 'library-1',
      items,
      dialogueEditor: dialogue,
    }), { wrapper: wrapper(queryClient) });

    await act(async () => {
      await expect(result.current.saveChoice(items[0].id, {
        index: 3,
        text: 'Leave',
        targetLabel: 'LeavePath',
        commands: 'Score +1',
      })).resolves.toBe(true);
    });

    expect(dialogue.waitForIdle).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/script-flow/project-1/library-1',
    );
    const post = fetchMock.mock.calls[1];
    expect(post?.[0]).toBe('/api/script-flow/project-1/library-1');
    expect(post?.[1]).toEqual(expect.objectContaining({ method: 'POST' }));
    const body = JSON.parse(String((post?.[1] as RequestInit).body));
    expect(body).toEqual({
      expectedFingerprint: 'a'.repeat(32),
      requestId: expect.any(String),
      edits: [{
        type: 'option',
        rowId: items[0].id,
        optionIndex: 3,
        text: 'Leave',
        commands: 'Score +1',
        target: { kind: 'row', rowId: '22222222-2222-4222-8222-222222222222' },
      }],
    });
    expect(dialogue.refreshAfterFlow).toHaveBeenCalledTimes(1);
  });

  it('surfaces a retryable 409 without silently replaying stale choice data', async () => {
    const dialogue = dialogueEditor();
    const queryClient = new QueryClient();
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(response({
        rows: [{ id: items[0].id, values: { Label: 'Start', Option0: 'Stay' } }],
        fingerprint: 'b'.repeat(32),
        canEdit: true,
        diagnostics: [],
      }))
      .mockResolvedValueOnce(response({
        error: 'Script or source changed.',
      }, 409));
    const { result } = renderHook(() => useScriptConversationEditor({
      projectId: 'project-1',
      libraryId: 'library-1',
      items,
      dialogueEditor: dialogue,
    }), { wrapper: wrapper(queryClient) });

    await act(async () => {
      await expect(result.current.saveChoice(items[0].id, {
        index: 0, text: 'Wait', commands: '',
      })).resolves.toBe(false);
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(dialogue.refreshAfterFlow).not.toHaveBeenCalled();
    expect(result.current.error).toMatch(/changed/i);
    expect(result.current.retryable).toBe(true);
  });

  it('delegates scene insertion to production source synchronization', async () => {
    const dialogue = dialogueEditor();
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useScriptConversationEditor({
      projectId: 'project-1',
      libraryId: 'library-1',
      items,
      dialogueEditor: dialogue,
    }), { wrapper: wrapper(queryClient) });

    await act(async () => {
      await expect(result.current.insert({ kind: 'scene', title: 'Roof' }))
        .resolves.toBe(true);
    });

    expect(dialogue.insertSourceBlock).toHaveBeenCalledWith({
      kind: 'scene', text: 'Roof', afterText: 'Mara（waits）：Hello',
    });
    expect(dialogue.insertAfterBlock).not.toHaveBeenCalled();
  });

  it('delegates scene edit and delete to atomic source synchronization', async () => {
    const scene = {
      kind: 'scene' as const,
      id: '22222222-2222-4222-8222-222222222222',
      title: 'Moonlit dock',
      rowIds: ['22222222-2222-4222-8222-222222222222'],
    };
    const dialogue = dialogueEditor();
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useScriptConversationEditor({
      projectId: 'project-1',
      libraryId: 'library-1',
      items: [scene],
      dialogueEditor: dialogue,
    }), { wrapper: wrapper(queryClient) });

    await act(async () => {
      await expect(result.current.save(scene.id, { kind: 'scene', title: 'Upper hall' }))
        .resolves.toBe(true);
      await expect(result.current.remove(scene.id)).resolves.toBe(true);
    });

    expect(dialogue.saveSourceBlock).toHaveBeenCalledWith({
      blockId: scene.id,
      previousText: 'Moonlit dock',
      nextText: 'Upper hall',
    });
    expect(dialogue.deleteSourceBlock).toHaveBeenCalledWith({
      blockId: scene.id,
      sourceText: 'Upper hall',
    });
  });

  it('converts dialogue and narration through stable source block synchronization', async () => {
    const legacyCueId = '33333333-3333-4333-8333-333333333333';
    const legacyDialogue: Extract<ScriptConversationItem, { kind: 'dialogue' }> = {
      ...items[0] as Extract<ScriptConversationItem, { kind: 'dialogue' }>,
      rowIds: [legacyCueId, items[0].id],
    };
    const narration = {
      kind: 'narration' as const,
      id: '22222222-2222-4222-8222-222222222222',
      text: 'Rain falls.',
      rowIds: ['22222222-2222-4222-8222-222222222222'],
    };
    const dialogue = dialogueEditor();
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useScriptConversationEditor({
      projectId: 'project-1',
      libraryId: 'library-1',
      items: [legacyDialogue, narration],
      dialogueEditor: dialogue,
    }), { wrapper: wrapper(queryClient) });

    await act(async () => {
      await expect(result.current.convert(legacyDialogue.id, 'narration')).resolves.toBe(true);
      await expect(result.current.convert(narration.id, 'dialogue', 'Ivo')).resolves.toBe(true);
    });

    expect(dialogue.convertSourceBlock).toHaveBeenNthCalledWith(1, {
      blockId: items[0].id,
      previousText: 'Mara（waits）：Hello',
      text: 'Hello',
      previousKind: 'dialogue',
      nextKind: 'narration',
      previousSpeaker: 'Mara',
      previousSpeechType: '2',
      pairedCueBlockId: legacyCueId,
      pairedCueText: 'waits',
      pairedSpeechText: 'Mara：Hello',
    });
    expect(dialogue.convertSourceBlock).toHaveBeenNthCalledWith(2, {
      blockId: narration.id,
      previousText: 'Rain falls.',
      text: 'Rain falls.',
      previousKind: 'narration',
      nextKind: 'dialogue',
      nextSpeaker: 'Ivo',
    });
  });
});
