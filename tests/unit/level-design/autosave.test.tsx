/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import { useLevelDesignAutosave } from '@/features/level-design/hooks/useLevelDesignAutosave';
import { createEmptyLevelDesignScene } from '@/features/level-design/model/scene';

const key = 'keco.level-design.recovery:user-1:project-1:draft-1:page-1';
const initialScene = createEmptyLevelDesignScene();

describe('Level Design autosave', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    window.localStorage.clear();
  });

  afterEach(() => jest.useRealTimers());

  it('persists recovery immediately and saves after two idle seconds', async () => {
    const savePage = jest.fn().mockResolvedValue({ revision: 4 });
    const { result } = renderHook(() => useLevelDesignAutosave({
      pageId: 'page-1',
      revision: 3,
      initialScene,
      recoveryKey: key,
      enabled: true,
      savePage,
    }));
    const changed = { ...initialScene, grid: { ...initialScene.grid, visible: false } };

    act(() => result.current.update(changed));
    expect(result.current.status).toBe('dirty');
    expect(window.localStorage.getItem(key)).toContain('"revision":3');
    act(() => jest.advanceTimersByTime(1_999));
    expect(savePage).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTime(1));

    expect(savePage).toHaveBeenCalledWith({ pageId: 'page-1', expectedRevision: 3, scene: changed });
    await waitFor(() => expect(result.current.status).toBe('saved'));
    expect(window.localStorage.getItem(key)).toBeNull();
  });

  it('retains local work and suspends automatic saves on a revision conflict', async () => {
    const savePage = jest.fn().mockRejectedValue(Object.assign(new Error('changed elsewhere'), { code: 'CONFLICT' }));
    const { result } = renderHook(() => useLevelDesignAutosave({
      pageId: 'page-1', revision: 3, initialScene, recoveryKey: key, enabled: true, savePage,
    }));
    const changed = { ...initialScene, grid: { ...initialScene.grid, visible: false } };

    act(() => result.current.update(changed));
    await act(async () => jest.advanceTimersByTime(2_000));

    await waitFor(() => expect(result.current.status).toBe('conflict'));
    expect(result.current.conflict).toBe(true);
    expect(window.localStorage.getItem(key)).not.toBeNull();
  });
});
