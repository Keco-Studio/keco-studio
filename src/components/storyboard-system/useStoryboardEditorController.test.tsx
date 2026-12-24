/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { StoryboardRow } from '@/lib/storyboard-system/storyboardService';
import { saveBlob } from '@/lib/desktopRuntime';
import { useStoryboardEditorController } from './useStoryboardEditorController';

jest.mock('@/lib/desktopRuntime', () => ({ saveBlob: jest.fn() }));

const board: StoryboardRow = {
  id: '11111111-1111-4111-8111-111111111111',
  project_id: '22222222-2222-4222-8222-222222222222',
  folder_id: null,
  name: 'Door scene',
  source_script_library_id: '33333333-3333-4333-8333-333333333333',
  source_version: 'v1',
  source_fingerprint: 'fingerprint-v1',
  revision: 2,
  created_by: '44444444-4444-4444-8444-444444444444',
  created_at: '2026-12-24T00:00:00.000Z',
  updated_at: '2026-12-24T00:00:00.000Z',
  content: {
    version: 1,
    name: 'Door scene',
    directorNotes: '',
    source: null,
    dialogue: [],
    characters: [{ id: 'visitor', name: 'Visitor', appearance: 'Blue raincoat' }],
    shots: [],
  },
};

const sequenceBoard: StoryboardRow = {
  ...board,
  content: {
    ...board.content,
    characters: [
      ...board.content.characters,
      { id: 'host', name: 'Host', appearance: 'Black coat' },
    ],
    shots: [
      {
        id: 'door', sourceRowId: 'row-1', scene: 'Door', speaker: 'Visitor', dialogue: 'Hello',
        durationSeconds: 3, cameraMovement: 'static', effects: [], branches: [],
      },
      {
        id: 'hall', sourceRowId: 'row-2', scene: 'Hall', speaker: 'Host', dialogue: 'Come in',
        durationSeconds: 4, cameraMovement: 'push-in', effects: [], branches: [],
      },
    ],
  },
};

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    blob: async () => new Blob(['storyboard'], { type: 'text/html' }),
  } as Response;
}

describe('useStoryboardEditorController', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.useFakeTimers();
    jest.mocked(saveBlob).mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    Reflect.deleteProperty(globalThis, 'fetch');
  });

  it('autosaves after 700 ms with the exact current revision', async () => {
    const fetchMock = jest.fn().mockResolvedValue(jsonResponse({
      storyboard: { ...board, revision: 3 },
    }));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));

    act(() => result.current.change({ ...result.current.content, directorNotes: 'Hold on the door.' }));
    act(() => jest.advanceTimersByTime(699));
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTime(1));

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/storyboards/${board.id}`);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'PATCH', headers: { 'content-type': 'application/json' },
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      revision: 2,
      content: { ...board.content, directorNotes: 'Hold on the door.' },
    });
    await waitFor(() => expect(result.current.revision).toBe(3));
    expect(result.current.message).toBe('Saved');
  });

  it('preserves the recovery draft and revision when autosave conflicts', async () => {
    const fetchMock = jest.fn().mockResolvedValue(jsonResponse({ error: 'Conflict' }, 409));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));

    act(() => result.current.change({ ...result.current.content, directorNotes: 'Unsaved direction' }));
    await act(async () => jest.advanceTimersByTime(700));

    expect(result.current.revision).toBe(2);
    expect(result.current.message).toMatch(/changed elsewhere/i);
    expect(window.localStorage.getItem(
      `keco.storyboard.draft.v1:user-1:${board.id}`,
    )).toContain('Unsaved direction');
  });

  it('restores and discards a different browser recovery draft', () => {
    window.localStorage.setItem(`keco.storyboard.draft.v1:user-1:${board.id}`, JSON.stringify({
      storyboardId: board.id,
      userId: 'user-1',
      baseRevision: 2,
      savedAt: '2026-12-25T00:00:00.000Z',
      content: { ...board.content, directorNotes: 'Recovered direction' },
    }));
    const restored = renderHook(() => useStoryboardEditorController(board, 'user-1'));
    expect(restored.result.current.recoverableDraft).not.toBeNull();

    act(() => restored.result.current.restoreDraft());
    expect(restored.result.current.content.directorNotes).toBe('Recovered direction');
    restored.unmount();

    window.localStorage.setItem(`keco.storyboard.draft.v1:user-1:${board.id}`, JSON.stringify({
      storyboardId: board.id,
      userId: 'user-1',
      baseRevision: 2,
      savedAt: '2026-12-25T00:00:00.000Z',
      content: { ...board.content, directorNotes: 'Discard me' },
    }));
    const discarded = renderHook(() => useStoryboardEditorController(board, 'user-1'));
    act(() => discarded.result.current.discardDraft());
    expect(discarded.result.current.recoverableDraft).toBeNull();
    expect(window.localStorage.getItem(`keco.storyboard.draft.v1:user-1:${board.id}`)).toBeNull();
  });

  it('previews and applies an import without changing either request body', async () => {
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(jsonResponse({
        preview: {
          diff: { added: 2, removed: 1, invalidated: 3 },
          fingerprint: 'fingerprint-v2',
          sourceChanged: true,
        },
      }))
      .mockResolvedValueOnce(jsonResponse({ storyboard: {
        ...board,
        revision: 3,
        content: { ...board.content, name: 'Updated scene' },
      } }));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));

    await act(async () => result.current.previewImport('55555555-5555-4555-8555-555555555555'));
    expect(fetchMock.mock.calls[0]).toEqual([
      `/api/storyboards/${board.id}/import`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          mode: 'preview',
          scriptLibraryId: '55555555-5555-4555-8555-555555555555',
        }),
      }),
    ]);

    await act(async () => result.current.applyImport());
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      mode: 'apply',
      scriptLibraryId: '55555555-5555-4555-8555-555555555555',
      expectedRevision: 2,
      expectedFingerprint: 'fingerprint-v2',
    });
    expect(result.current.content.name).toBe('Updated scene');
    expect(result.current.revision).toBe(3);
  });

  it('generates and exports through the existing endpoints', async () => {
    const generated = {
      ...board.content,
      characters: [{ ...board.content.characters[0], reference: {
        path: 'private/reference.png', mimeType: 'image/png' as const,
      } }],
    };
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(jsonResponse({ storyboard: { ...board, revision: 3, content: generated } }))
      .mockResolvedValueOnce(jsonResponse({}));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));

    await act(async () => result.current.generate(
      { action: 'character-reference', characterId: 'visitor' },
      'visitor',
    ));
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      action: 'character-reference',
      characterId: 'visitor',
      revision: 2,
    });
    expect(result.current.content.characters[0]?.reference?.path).toBe('private/reference.png');

    await act(async () => result.current.exportHtml());
    expect(fetchMock.mock.calls[1]?.[0]).toBe(`/api/storyboards/${board.id}/export`);
    expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'Door scene.html', 'text/html');
  });

  it('flushes an immediate dirty edit before generation and uses the adopted revision', async () => {
    const dirty = { ...board.content, directorNotes: 'Keep the rain visible.' };
    const generated = { ...dirty, name: 'Generated scene' };
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(jsonResponse({ storyboard: { ...board, revision: 3, content: dirty } }))
      .mockResolvedValueOnce(jsonResponse({ storyboard: { ...board, revision: 4, content: generated } }));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));

    act(() => result.current.change(dirty));
    await act(async () => result.current.generate({ action: 'directions', brief: 'Quiet rain.' }, 'directions'));

    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      `/api/storyboards/${board.id}`,
      `/api/storyboards/${board.id}/generate`,
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ revision: 2, content: dirty });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      action: 'directions', brief: 'Quiet rain.', revision: 3,
    });
    expect(result.current.content).toEqual(generated);
    expect(result.current.revision).toBe(4);
  });

  it('rebases edits made during generation and persists them on the generated revision', async () => {
    const generated = { ...board.content, name: 'Generated scene' };
    let resolveGeneration!: (response: Response) => void;
    const fetchMock = jest.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveGeneration = resolve; }))
      .mockResolvedValueOnce(jsonResponse({ storyboard: {
        ...board,
        revision: 4,
        content: { ...generated, directorNotes: 'Edit made during generation' },
      } }));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));

    let generation!: Promise<void>;
    await act(async () => {
      generation = result.current.generate({ action: 'directions', brief: 'Quiet rain.' }, 'directions');
      await Promise.resolve();
    });
    act(() => result.current.change({
      ...result.current.content,
      directorNotes: 'Edit made during generation',
    }));
    await act(async () => jest.advanceTimersByTime(700));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveGeneration(jsonResponse({ storyboard: { ...board, revision: 3, content: generated } }));
    await act(async () => generation);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      revision: 3,
      content: { ...generated, directorNotes: 'Edit made during generation' },
    });
    expect(result.current.content).toEqual({
      ...generated,
      directorNotes: 'Edit made during generation',
    });
    expect(result.current.revision).toBe(4);
  });

  it.each([
    [
      'shot deletion',
      (content: StoryboardRow['content']) => ({
        ...content,
        shots: content.shots.filter((shot) => shot.id !== 'hall'),
      }),
      ['door'],
    ],
    [
      'shot reorder',
      (content: StoryboardRow['content']) => ({ ...content, shots: [...content.shots].reverse() }),
      ['hall', 'door'],
    ],
    [
      'template replacement',
      (content: StoryboardRow['content']) => ({
        ...content,
        shots: [{
          id: 'window', sourceRowId: null, scene: 'Window', speaker: 'Narrator', dialogue: 'Rain',
          durationSeconds: 5, cameraMovement: 'pan-left' as const, effects: [], branches: [],
        }],
      }),
      ['window'],
    ],
  ])('preserves an in-flight local %s while adopting generation fields', async (_name, edit, expectedIds) => {
    const generated = { ...sequenceBoard.content, directorNotes: 'Generated direction' };
    let resolveGeneration!: (response: Response) => void;
    const fetchMock = jest.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveGeneration = resolve; }))
      .mockImplementationOnce(async (_url, init) => {
        const saved = JSON.parse(String(init?.body)).content;
        return jsonResponse({ storyboard: { ...sequenceBoard, revision: 4, content: saved } });
      });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(sequenceBoard, 'user-1'));

    let generation!: Promise<void>;
    await act(async () => {
      generation = result.current.generate({ action: 'directions', brief: 'Quiet rain.' }, 'directions');
      await Promise.resolve();
    });
    act(() => result.current.change(edit(result.current.content)));
    resolveGeneration(jsonResponse({ storyboard: {
      ...sequenceBoard,
      revision: 3,
      content: generated,
    } }));
    await act(async () => generation);

    expect(result.current.content.shots.map((shot) => shot.id)).toEqual(expectedIds);
    expect(result.current.content.directorNotes).toBe('Generated direction');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('preserves a character deletion made while generation is in flight', async () => {
    const generated = { ...sequenceBoard.content, directorNotes: 'Generated direction' };
    let resolveGeneration!: (response: Response) => void;
    const fetchMock = jest.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveGeneration = resolve; }))
      .mockImplementationOnce(async (_url, init) => {
        const saved = JSON.parse(String(init?.body)).content;
        return jsonResponse({ storyboard: { ...sequenceBoard, revision: 4, content: saved } });
      });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(sequenceBoard, 'user-1'));

    let generation!: Promise<void>;
    await act(async () => {
      generation = result.current.generate({ action: 'directions', brief: 'Quiet rain.' }, 'directions');
      await Promise.resolve();
    });
    act(() => result.current.change({
      ...result.current.content,
      characters: result.current.content.characters.filter((character) => character.id !== 'host'),
    }));
    resolveGeneration(jsonResponse({ storyboard: {
      ...sequenceBoard,
      revision: 3,
      content: generated,
    } }));
    await act(async () => generation);

    expect(result.current.content.characters.map((character) => character.id)).toEqual(['visitor']);
    expect(result.current.content.directorNotes).toBe('Generated direction');
  });

  it('flushes dirty content before applying an import', async () => {
    const dirty = { ...board.content, directorNotes: 'Preserve this direction.' };
    const imported = { ...dirty, name: 'Imported scene' };
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(jsonResponse({ preview: {
        diff: { added: 1, removed: 0, invalidated: 0 },
        fingerprint: 'fingerprint-v2',
        sourceChanged: true,
      } }))
      .mockResolvedValueOnce(jsonResponse({ storyboard: { ...board, revision: 3, content: dirty } }))
      .mockResolvedValueOnce(jsonResponse({ storyboard: { ...board, revision: 4, content: imported } }));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));

    await act(async () => result.current.previewImport('55555555-5555-4555-8555-555555555555'));
    act(() => result.current.change(dirty));
    await act(async () => result.current.applyImport());

    expect(fetchMock.mock.calls[1]?.[0]).toBe(`/api/storyboards/${board.id}`);
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toMatchObject({
      mode: 'apply',
      expectedRevision: 3,
    });
    expect(result.current.content).toEqual(imported);
    expect(result.current.revision).toBe(4);
  });

  it('preserves a shot deletion made while an import is in flight', async () => {
    let resolveImport!: (response: Response) => void;
    const imported = { ...sequenceBoard.content, name: 'Imported sequence' };
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(jsonResponse({ preview: {
        diff: { added: 0, removed: 0, invalidated: 1 },
        fingerprint: 'fingerprint-v2',
        sourceChanged: true,
      } }))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveImport = resolve; }))
      .mockImplementationOnce(async (_url, init) => {
        const saved = JSON.parse(String(init?.body)).content;
        return jsonResponse({ storyboard: { ...sequenceBoard, revision: 4, content: saved } });
      });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(sequenceBoard, 'user-1'));

    await act(async () => result.current.previewImport('55555555-5555-4555-8555-555555555555'));
    let apply!: Promise<void>;
    await act(async () => {
      apply = result.current.applyImport();
      await Promise.resolve();
    });
    act(() => result.current.change({
      ...result.current.content,
      shots: result.current.content.shots.filter((shot) => shot.id !== 'hall'),
    }));
    resolveImport(jsonResponse({ storyboard: {
      ...sequenceBoard,
      revision: 3,
      content: imported,
    } }));
    await act(async () => apply);

    expect(result.current.content.name).toBe('Imported sequence');
    expect(result.current.content.shots.map((shot) => shot.id)).toEqual(['door']);
  });

  it('retains server additions and their branch targets while preserving local membership, order, and field edits', async () => {
    const roof = {
      id: 'roof', sourceRowId: 'row-3', scene: 'Roof', speaker: '', dialogue: 'Wind',
      durationSeconds: 2, cameraMovement: 'static' as const, effects: [], branches: [],
    };
    const base = {
      ...sequenceBoard,
      content: { ...sequenceBoard.content, shots: [...sequenceBoard.content.shots, roof] },
    };
    const serverContent = {
      ...base.content,
      name: 'Imported with a branch',
      characters: [
        { id: 'guide', name: 'Guide', appearance: 'Yellow umbrella' },
        { ...base.content.characters[0], appearance: 'Waterproof blue raincoat' },
        base.content.characters[1],
      ],
      shots: [
        {
          ...base.content.shots[0],
          scene: 'Server doorway',
          branches: [{ choiceText: 'Look outside', targetShotId: 'window' }],
        },
        {
          id: 'window', sourceRowId: 'row-4', scene: 'Window', speaker: '', dialogue: 'Rain',
          durationSeconds: 5, cameraMovement: 'pan-left' as const, effects: [], branches: [],
        },
        base.content.shots[1],
        roof,
      ],
    };
    const localBalcony = {
      id: 'balcony', sourceRowId: null, scene: 'Balcony', speaker: '', dialogue: 'Local template',
      durationSeconds: 6, cameraMovement: 'pull-back' as const, effects: [], branches: [],
    };
    let resolveImport!: (response: Response) => void;
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(jsonResponse({ preview: {
        diff: { added: 1, removed: 0, invalidated: 1 },
        fingerprint: 'fingerprint-v3',
        sourceChanged: true,
      } }))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveImport = resolve; }))
      .mockImplementationOnce(async (_url, init) => {
        const content = JSON.parse(String(init?.body)).content;
        return jsonResponse({ storyboard: { ...base, revision: 4, content } });
      });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(base, 'user-1'));

    await act(async () => result.current.previewImport('55555555-5555-4555-8555-555555555555'));
    let applying!: Promise<void>;
    await act(async () => {
      applying = result.current.applyImport();
      await Promise.resolve();
    });
    act(() => result.current.change({
      ...result.current.content,
      characters: [
        { ...result.current.content.characters[0], name: 'Local Visitor' },
        { id: 'narrator', name: 'Narrator', appearance: 'Local template character' },
      ],
      shots: [
        result.current.content.shots[1],
        localBalcony,
        { ...result.current.content.shots[0], dialogue: 'Local dialogue wins' },
      ],
    }));
    resolveImport(jsonResponse({ storyboard: { ...base, revision: 3, content: serverContent } }));
    await act(async () => applying);

    expect(result.current.content.characters.map((character) => character.id))
      .toEqual(['guide', 'visitor', 'narrator']);
    expect(result.current.content.characters.find((character) => character.id === 'visitor'))
      .toMatchObject({ name: 'Local Visitor', appearance: 'Waterproof blue raincoat' });
    expect(result.current.content.shots.map((shot) => shot.id))
      .toEqual(['hall', 'balcony', 'door', 'window']);
    expect(result.current.content.shots.find((shot) => shot.id === 'door')).toMatchObject({
      scene: 'Server doorway',
      dialogue: 'Local dialogue wins',
      branches: [{ choiceText: 'Look outside', targetShotId: 'window' }],
    });
    expect(result.current.content.shots.find((shot) => shot.id === 'roof')).toBeUndefined();
    expect(result.current.content.name).toBe('Imported with a branch');
    expect(result.current.revision).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('removes unchanged server-deleted entities but preserves locally edited deletions schema-validly', async () => {
    const roof = {
      id: 'roof', sourceRowId: 'row-3', scene: 'Roof', speaker: '', dialogue: 'Wind',
      durationSeconds: 2, cameraMovement: 'static' as const, effects: [], branches: [],
    };
    const base = {
      ...sequenceBoard,
      content: {
        ...sequenceBoard.content,
        shots: [
          sequenceBoard.content.shots[0],
          {
            ...sequenceBoard.content.shots[1],
            branches: [{ choiceText: 'Climb', targetShotId: 'roof' }],
          },
          roof,
        ],
      },
    };
    const serverContent = {
      ...base.content,
      directorNotes: 'Server removed the upper sequence',
      characters: [{ ...base.content.characters[0], appearance: 'Server blue coat' }],
      shots: [base.content.shots[0]],
    };
    let resolveGeneration!: (response: Response) => void;
    const fetchMock = jest.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveGeneration = resolve; }))
      .mockImplementationOnce(async (_url, init) => {
        const content = JSON.parse(String(init?.body)).content;
        return jsonResponse({ storyboard: { ...base, revision: 4, content } });
      });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(base, 'user-1'));

    let generation!: Promise<void>;
    await act(async () => {
      generation = result.current.generate({ action: 'directions', brief: 'Trim upstairs.' }, 'directions');
      await Promise.resolve();
    });
    act(() => result.current.change({
      ...result.current.content,
      characters: result.current.content.characters.map((character) => character.id === 'visitor'
        ? { ...character, name: 'Local Visitor' }
        : character),
      shots: result.current.content.shots.map((shot) => shot.id === 'hall'
        ? { ...shot, dialogue: 'Locally preserved hall' }
        : shot),
    }));
    resolveGeneration(jsonResponse({ storyboard: { ...base, revision: 3, content: serverContent } }));
    await act(async () => generation);

    expect(result.current.content.characters.map((character) => character.id)).toEqual(['visitor']);
    expect(result.current.content.characters[0]).toMatchObject({
      name: 'Local Visitor', appearance: 'Server blue coat',
    });
    expect(result.current.content.shots.map((shot) => shot.id)).toEqual(['door', 'hall']);
    expect(result.current.content.shots[1]).toMatchObject({
      dialogue: 'Locally preserved hall',
      branches: [{ choiceText: 'Climb', targetShotId: null }],
    });
    expect(result.current.content.directorNotes).toBe('Server removed the upper sequence');
    expect(result.current.revision).toBe(4);
  });

  it('runs a later queued save after a malformed operation response', async () => {
    const dirty = { ...board.content, directorNotes: 'Recovered after malformed response' };
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(jsonResponse({ storyboard: {
        ...board,
        revision: 3,
        content: { ...board.content, shots: [{ id: 'invalid' }] },
      } }))
      .mockResolvedValueOnce(jsonResponse({ storyboard: { ...board, revision: 3, content: dirty } }));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));

    await act(async () => result.current.generate(
      { action: 'directions', brief: 'Malformed response.' },
      'directions',
    ));
    act(() => result.current.change(dirty));
    await act(async () => result.current.flushPendingSave());

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(`/api/storyboards/${board.id}`);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      revision: 2,
      content: dirty,
    });
    expect(result.current.revision).toBe(3);
    expect(result.current.content.directorNotes).toBe('Recovered after malformed response');
  });

  it.each([
    ['export', async (controller: ReturnType<typeof useStoryboardEditorController>) => controller.exportHtml()],
    ['full preview', async (controller: ReturnType<typeof useStoryboardEditorController>) => controller.openPreview()],
  ])('flushes dirty content before opening %s', async (kind, runAction) => {
    const dirty = { ...board.content, directorNotes: `Dirty before ${kind}` };
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(jsonResponse({ storyboard: { ...board, revision: 3, content: dirty } }))
      .mockResolvedValueOnce(jsonResponse({}));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));

    act(() => result.current.change(dirty));
    await act(async () => runAction(result.current));

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/storyboards/${board.id}`);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ revision: 2, content: dirty });
    if (kind === 'export') {
      expect(fetchMock.mock.calls[1]?.[0]).toBe(`/api/storyboards/${board.id}/export`);
      expect(saveBlob).toHaveBeenCalled();
    } else {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result.current.previewOpen).toBe(true);
    }
  });

  it('refetches export after an edit made while the response body is in flight', async () => {
    let resolveStaleBlob!: (blob: Blob) => void;
    const staleBlob = new Blob(['stale'], { type: 'text/html' });
    const latestBlob = new Blob(['latest'], { type: 'text/html' });
    const dirty = { ...board.content, directorNotes: 'Edit during export body' };
    const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/export') && fetchMock.mock.calls.filter(([value]) => String(value).endsWith('/export')).length === 1) {
        return {
          ok: true,
          status: 200,
          json: async () => ({}),
          blob: () => new Promise<Blob>((resolve) => { resolveStaleBlob = resolve; }),
        } as Response;
      }
      if (init?.method === 'PATCH') {
        return jsonResponse({ storyboard: { ...board, revision: 3, content: dirty } });
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({}),
        blob: async () => latestBlob,
      } as Response;
    });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));

    let exporting!: Promise<void>;
    await act(async () => {
      exporting = result.current.exportHtml();
      await Promise.resolve();
      await Promise.resolve();
    });
    act(() => result.current.change(dirty));
    resolveStaleBlob(staleBlob);
    await act(async () => exporting);

    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
      `/api/storyboards/${board.id}/export`,
      `/api/storyboards/${board.id}`,
      `/api/storyboards/${board.id}/export`,
    ]);
    expect(saveBlob).toHaveBeenCalledTimes(1);
    expect(saveBlob).toHaveBeenCalledWith(latestBlob, 'Door scene.html', 'text/html');
  });

  it('uploads a character portrait as multipart and adopts the CAS-saved revision without a duplicate autosave', async () => {
    const uploaded = {
      ...board.content,
      characters: [{ ...board.content.characters[0], reference: {
        path: 'private/uploaded.webp', mimeType: 'image/webp' as const, width: 640, height: 960,
      } }],
    };
    const fetchMock = jest.fn().mockResolvedValue(jsonResponse({
      storyboard: { ...board, revision: 3, content: uploaded },
    }));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));
    const file = new File(['portrait'], 'visitor.webp', { type: 'image/webp' });

    await act(async () => result.current.uploadCharacterReference('visitor', file));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/storyboards/${board.id}/characters/visitor/reference`,
    );
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST' });
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toBeUndefined();
    const body = fetchMock.mock.calls[0]?.[1]?.body as FormData;
    expect(body.get('revision')).toBe('2');
    expect(body.get('file')).toBe(file);
    expect(result.current.content.characters[0]?.reference?.path).toBe('private/uploaded.webp');
    expect(result.current.revision).toBe(3);
    expect(result.current.message).toBe('Portrait uploaded.');
    expect(window.localStorage.getItem(
      `keco.storyboard.draft.v1:user-1:${board.id}`,
    )).toContain('private/uploaded.webp');

    await act(async () => jest.advanceTimersByTime(700));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('exposes portrait upload busy and error state while preserving current content', async () => {
    let resolveFetch!: (response: Response) => void;
    const fetchMock = jest.fn(() => new Promise<Response>((resolve) => { resolveFetch = resolve; }));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));
    const file = new File(['portrait'], 'visitor.png', { type: 'image/png' });

    let upload!: Promise<void>;
    await act(async () => {
      upload = result.current.uploadCharacterReference('visitor', file);
      await Promise.resolve();
    });
    expect(result.current.busyKey).toBe('reference-upload:visitor');

    resolveFetch(jsonResponse({
      error: 'Storyboard changed elsewhere. Reload before uploading again.',
    }, 409));
    await act(async () => upload);

    expect(result.current.busyKey).toBe('');
    expect(result.current.referenceUploadError).toMatch(/changed elsewhere/i);
    expect(result.current.content.characters[0]?.reference).toBeUndefined();
    expect(result.current.revision).toBe(2);
  });

  it('flushes a dirty profile before immediate upload and uses the adopted revision', async () => {
    const dirty = {
      ...board.content,
      characters: [{ ...board.content.characters[0], appearance: 'Blue raincoat and red scarf' }],
    };
    const uploaded = {
      ...dirty,
      characters: [{ ...dirty.characters[0], reference: {
        path: 'private/uploaded.png', mimeType: 'image/png' as const, width: 640, height: 960,
      } }],
    };
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(jsonResponse({ storyboard: { ...board, revision: 3, content: dirty } }))
      .mockResolvedValueOnce(jsonResponse({ storyboard: { ...board, revision: 4, content: uploaded } }));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));
    const file = new File(['portrait'], 'visitor.png', { type: 'image/png' });

    act(() => result.current.change(dirty));
    await act(async () => result.current.uploadCharacterReference('visitor', file));

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/storyboards/${board.id}`);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      revision: 2,
      content: dirty,
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      `/api/storyboards/${board.id}/characters/visitor/reference`,
    );
    const uploadBody = fetchMock.mock.calls[1]?.[1]?.body as FormData;
    expect(uploadBody.get('revision')).toBe('3');
    expect(result.current.content.characters[0]).toMatchObject({
      appearance: 'Blue raincoat and red scarf',
      reference: { path: 'private/uploaded.png' },
    });
    expect(result.current.revision).toBe(4);
  });

  it('merges the uploaded reference into edits made during the request and autosaves both', async () => {
    const uploaded = {
      ...board.content,
      characters: [{ ...board.content.characters[0], reference: {
        path: 'private/uploaded.png', mimeType: 'image/png' as const, width: 640, height: 960,
      } }],
    };
    let resolveUpload!: (response: Response) => void;
    const fetchMock = jest.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveUpload = resolve; }))
      .mockResolvedValueOnce(jsonResponse({ storyboard: {
        ...board,
        revision: 4,
        content: { ...uploaded, directorNotes: 'Changed during upload' },
      } }));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));
    const file = new File(['portrait'], 'visitor.png', { type: 'image/png' });

    let upload!: Promise<void>;
    await act(async () => {
      upload = result.current.uploadCharacterReference('visitor', file);
      await Promise.resolve();
    });
    act(() => result.current.change({
      ...result.current.content,
      directorNotes: 'Changed during upload',
    }));
    await act(async () => jest.advanceTimersByTime(700));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveUpload(jsonResponse({ storyboard: { ...board, revision: 3, content: uploaded } }));
    await act(async () => upload);

    expect(result.current.content.directorNotes).toBe('Changed during upload');
    expect(result.current.content.characters[0]?.reference?.path).toBe('private/uploaded.png');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      revision: 3,
      content: {
        ...uploaded,
        directorNotes: 'Changed during upload',
      },
    });
    expect(result.current.revision).toBe(4);
  });

  it('adopts a committed replacement and surfaces its old-file cleanup warning', async () => {
    const uploaded = {
      ...board.content,
      characters: [{ ...board.content.characters[0], reference: {
        path: 'private/uploaded.png', mimeType: 'image/png' as const, width: 640, height: 960,
      } }],
    };
    const warning = 'Portrait was saved, but the previous portrait cleanup must be retried.';
    const fetchMock = jest.fn().mockResolvedValue(jsonResponse({
      storyboard: { ...board, revision: 3, content: uploaded },
      warning,
      code: 'reference_cleanup_failed',
    }));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(board, 'user-1'));

    await act(async () => result.current.uploadCharacterReference(
      'visitor',
      new File(['portrait'], 'visitor.png', { type: 'image/png' }),
    ));

    expect(result.current.content.characters[0]?.reference?.path).toBe('private/uploaded.png');
    expect(result.current.revision).toBe(3);
    expect(result.current.referenceUploadError).toBe(warning);
    expect(result.current.message).toBe(warning);
  });

  it('flushes dirty content before uploading a shot backdrop and adopts server media metadata', async () => {
    const backdropBoard: StoryboardRow = {
      ...board,
      content: {
        ...board.content,
        shots: [{
          id: 'door', sourceRowId: null, scene: 'Door', speaker: 'Visitor', dialogue: 'Hello',
          durationSeconds: 3, cameraMovement: 'static', effects: [], branches: [],
          artwork: { path: 'private/old-art.png', mimeType: 'image/png' },
        }],
      },
    };
    const dirty = { ...backdropBoard.content, directorNotes: 'Use the uploaded room.' };
    const uploaded = {
      ...dirty,
      shots: [{
        ...dirty.shots[0],
        artwork: undefined,
        backdrop: {
          path: 'private/uploaded-room.webp', mimeType: 'image/webp' as const,
          width: 1920, height: 1080,
        },
      }],
    };
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(jsonResponse({ storyboard: { ...backdropBoard, revision: 3, content: dirty } }))
      .mockResolvedValueOnce(jsonResponse({ storyboard: { ...backdropBoard, revision: 4, content: uploaded } }));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const { result } = renderHook(() => useStoryboardEditorController(backdropBoard, 'user-1'));
    const file = new File(['room'], 'room.webp', { type: 'image/webp' });

    act(() => result.current.change(dirty));
    await act(async () => result.current.uploadShotBackdrop('door', file));

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/storyboards/${board.id}`);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      `/api/storyboards/${board.id}/shots/door/backdrop`,
    );
    const body = fetchMock.mock.calls[1]?.[1]?.body as FormData;
    expect(body.get('revision')).toBe('3');
    expect(body.get('file')).toBe(file);
    expect(result.current.content.directorNotes).toBe('Use the uploaded room.');
    expect(result.current.content.shots[0]).toMatchObject({
      artwork: undefined,
      backdrop: { path: 'private/uploaded-room.webp', width: 1920, height: 1080 },
    });
    expect(result.current.revision).toBe(4);
  });
});
