/** @jest-environment jsdom */

import { StrictMode, type PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { StoryboardRow } from '@/lib/storyboard-system/storyboardService';
import { useScriptStoryboard } from './useScriptStoryboard';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const LIBRARY_ID = '22222222-2222-4222-8222-222222222222';

function storyboard(overrides: Partial<StoryboardRow> = {}): StoryboardRow {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    project_id: PROJECT_ID,
    folder_id: null,
    name: 'Quest board',
    source_script_library_id: LIBRARY_ID,
    source_version: '1',
    source_fingerprint: 'script-v1',
    content: {
      version: 1,
      name: 'Quest board',
      directorNotes: '',
      dialogue: [],
      characters: [],
      shots: [],
      source: null,
    },
    revision: 1,
    created_by: '44444444-4444-4444-8444-444444444444',
    created_at: '2026-12-24T00:00:00.000Z',
    updated_at: '2026-12-24T00:00:00.000Z',
    ...overrides,
  };
}

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function strictWrapper({ children }: PropsWithChildren) {
  return <StrictMode>{children}</StrictMode>;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('useScriptStoryboard', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(globalThis, 'fetch');
  });

  it('does not fetch while the Storyboard view is disabled', () => {
    const fetchMock = jest.fn();
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: fetchMock,
    });

    const { result } = renderHook(() => useScriptStoryboard({
      projectId: PROJECT_ID,
      libraryId: LIBRARY_ID,
      libraryName: 'Quest',
      enabled: false,
    }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({
      storyboard: null,
      loading: false,
      creating: false,
      error: null,
    });
  });

  it('reuses the latest board linked to the active Script library', async () => {
    const older = storyboard({
      id: '55555555-5555-4555-8555-555555555555',
      updated_at: '2026-12-20T00:00:00.000Z',
    });
    const newer = storyboard({
      id: '66666666-6666-4666-8666-666666666666',
      updated_at: '2026-12-25T00:00:00.000Z',
    });
    const otherLibrary = storyboard({
      id: '77777777-7777-4777-8777-777777777777',
      source_script_library_id: '88888888-8888-4888-8888-888888888888',
      updated_at: '2026-12-26T00:00:00.000Z',
    });
    const fetchMock = jest.fn().mockResolvedValue(response({
      storyboards: [older, otherLibrary, newer],
    }));
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: fetchMock,
    });

    const { result } = renderHook(() => useScriptStoryboard({
      projectId: PROJECT_ID,
      libraryId: LIBRARY_ID,
      libraryName: 'Quest',
      enabled: true,
    }));

    await waitFor(() => expect(result.current.storyboard?.id).toBe(newer.id));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/storyboards?projectId=${encodeURIComponent(PROJECT_ID)}`,
    );
    expect(result.current).toMatchObject({ loading: false, creating: false, error: null });
  });

  it('shares one creation request across Strict Mode consumers', async () => {
    const post = deferred<Response>();
    const created = storyboard();
    const fetchMock = jest.fn((_: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') return post.promise;
      return Promise.resolve(response({ storyboards: [] }));
    });
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: fetchMock,
    });
    const input = {
      projectId: PROJECT_ID,
      libraryId: LIBRARY_ID,
      libraryName: 'Quest',
      enabled: true,
    };

    const first = renderHook(() => useScriptStoryboard(input), { wrapper: strictWrapper });
    const second = renderHook(() => useScriptStoryboard(input), { wrapper: strictWrapper });

    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
      expect(first.result.current.creating).toBe(true);
      expect(second.result.current.creating).toBe(true);
    });
    const createCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(createCall).toEqual([
      '/api/storyboards',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          projectId: PROJECT_ID,
          folderId: null,
          name: 'Quest board',
          scriptLibraryId: LIBRARY_ID,
        }),
      }),
    ]);

    await act(async () => {
      post.resolve(response({ storyboard: created }, 201));
      await post.promise;
    });
    await waitFor(() => {
      expect(first.result.current.storyboard?.id).toBe(created.id);
      expect(second.result.current.storyboard?.id).toBe(created.id);
    });
  });

  it('keeps an error stable until retry is invoked', async () => {
    const recovered = storyboard();
    const fetchMock = jest.fn()
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce(response({ storyboards: [recovered] }));
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: fetchMock,
    });
    const input = {
      projectId: PROJECT_ID,
      libraryId: LIBRARY_ID,
      libraryName: 'Quest',
      enabled: true,
    };
    const { result, rerender } = renderHook(() => useScriptStoryboard(input));

    await waitFor(() => expect(result.current.error).toBe('Network unavailable'));
    rerender();
    expect(result.current.error).toBe('Network unavailable');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    act(() => result.current.retry());
    await waitFor(() => expect(result.current.storyboard?.id).toBe(recovered.id));
    expect(result.current.error).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a failed creation when the board view is revisited', async () => {
    const recovered = storyboard();
    let getCount = 0;
    const fetchMock = jest.fn((_: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return Promise.resolve(response({ error: 'Creation unavailable' }, 503));
      }
      getCount += 1;
      return Promise.resolve(response({
        storyboards: getCount === 1 ? [] : [recovered],
      }));
    });
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: fetchMock,
    });
    const input = {
      projectId: PROJECT_ID,
      libraryId: LIBRARY_ID,
      libraryName: 'Quest',
    };
    const { result, rerender } = renderHook(
      ({ enabled }) => useScriptStoryboard({ ...input, enabled }),
      { initialProps: { enabled: true } },
    );

    await waitFor(() => expect(result.current.error).toBe('Creation unavailable'));
    expect(fetchMock).toHaveBeenCalledTimes(2);

    rerender({ enabled: false });
    expect(result.current.error).toBe('Creation unavailable');
    rerender({ enabled: true });
    await act(async () => Promise.resolve());
    expect(result.current.error).toBe('Creation unavailable');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    act(() => result.current.retry());
    await waitFor(() => expect(result.current.storyboard?.id).toBe(recovered.id));
    expect(result.current.error).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('allows an explicit refresh to clear and retry a stable error', async () => {
    const recovered = storyboard();
    const fetchMock = jest.fn()
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce(response({ storyboards: [recovered] }));
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: fetchMock,
    });
    const { result } = renderHook(() => useScriptStoryboard({
      projectId: PROJECT_ID,
      libraryId: LIBRARY_ID,
      libraryName: 'Quest',
      enabled: true,
    }));

    await waitFor(() => expect(result.current.error).toBe('Network unavailable'));
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.storyboard?.id).toBe(recovered.id));
    expect(result.current.error).toBeNull();
  });
});
