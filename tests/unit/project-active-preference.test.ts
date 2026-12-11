import { beforeEach, describe, expect, it } from '@jest/globals';
import {
  readCreateMapProjectPreference,
  writeCreateMapProjectPreference,
} from '@/lib/create-map/projectPreference';
import {
  readSimulationProjectPreference,
} from '@/lib/simulation/projectPreference';
import {
  readScriptProjectPreference,
} from '@/lib/script-system/projectPreference';
import {
  readLevelDesignProjectPreference,
} from '@/lib/level-design/projectPreference';

describe('active project preference', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: globalThis.localStorage,
        dispatchEvent: () => true,
      },
    });
  });

  it('uses a Map project selection in Simulator and Script', () => {
    writeCreateMapProjectPreference({
      projectId: 'project-1',
      projectName: 'Shared project',
    });

    expect(readCreateMapProjectPreference()).toEqual({
      projectId: 'project-1',
      projectName: 'Shared project',
    });
    expect(readSimulationProjectPreference()).toEqual({
      projectId: 'project-1',
      projectName: 'Shared project',
    });
    expect(readScriptProjectPreference()).toEqual({
      projectId: 'project-1',
      projectName: 'Shared project',
    });
  });

  it('ignores a virtual active project and falls back to the Level Design project', () => {
    store.set('keco.active-project-preference', JSON.stringify({
      projectId: 'storyboard-system',
      projectName: 'Storyboard',
    }));
    store.set('keco.level-design.projectPreference', JSON.stringify({
      projectId: '11111111-1111-4111-8111-111111111111',
      projectName: 'Playable project',
    }));

    expect(readLevelDesignProjectPreference()).toEqual({
      projectId: '11111111-1111-4111-8111-111111111111',
      projectName: 'Playable project',
    });
  });

  it('returns no Level Design project when all stored ids are non-UUID values', () => {
    store.set('keco.active-project-preference', JSON.stringify({
      projectId: 'storyboard-system',
      projectName: 'Storyboard',
    }));
    store.set('keco.level-design.projectPreference', JSON.stringify({
      projectId: 'project-1',
      projectName: 'Legacy project',
    }));

    expect(readLevelDesignProjectPreference()).toBeNull();
  });
});
