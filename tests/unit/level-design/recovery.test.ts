/** @jest-environment jsdom */

import {
  clearLevelDesignRecovery,
  readLevelDesignRecovery,
  writeLevelDesignRecovery,
} from '@/features/level-design/model/recovery';
import { createEmptyLevelDesignScene } from '@/features/level-design/model/scene';

const key = 'keco.level-design.recovery:user-1:project-1:draft-1:page-1';

describe('Level Design local recovery', () => {
  beforeEach(() => window.localStorage.clear());

  it('round-trips a validated scene and clears it after persistence', () => {
    const value = {
      scene: createEmptyLevelDesignScene(),
      revision: 3,
      savedAt: '2026-12-02T00:00:00.000Z',
    };

    writeLevelDesignRecovery(key, value);
    expect(readLevelDesignRecovery(key)).toEqual(value);
    clearLevelDesignRecovery(key);
    expect(readLevelDesignRecovery(key)).toBeNull();
  });

  it('ignores malformed or unsupported recovery payloads', () => {
    window.localStorage.setItem(key, '{broken');
    expect(readLevelDesignRecovery(key)).toBeNull();

    window.localStorage.setItem(key, JSON.stringify({
      scene: { ...createEmptyLevelDesignScene(), schemaVersion: 2 },
      revision: 3,
      savedAt: '2026-12-02T00:00:00.000Z',
    }));
    expect(readLevelDesignRecovery(key)).toBeNull();
  });
});
