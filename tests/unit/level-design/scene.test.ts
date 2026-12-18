import {
  LevelDesignSceneV1Schema,
  createEmptyLevelDesignScene,
  snapToGrid,
} from '@/features/level-design/model/scene';

describe('Level Design scene contract', () => {
  it('creates a valid empty V1 scene with the editing defaults', () => {
    const scene = createEmptyLevelDesignScene();

    expect(LevelDesignSceneV1Schema.parse(scene)).toEqual(scene);
    expect(scene).toEqual({
      schemaVersion: 1,
      size: { width: 1600, height: 900 },
      grid: { visible: true, size: 32 },
      viewport: { zoom: 1, panX: 32, panY: 32 },
      layers: {
        terrain: { visible: true, locked: false },
        markers: { visible: true, locked: false },
      },
      elements: [],
    });
  });

  it('rejects unsupported versions, duplicate IDs, and unknown fields', () => {
    const scene = createEmptyLevelDesignScene();
    const block = {
      id: '91db99be-a667-4e54-8bc6-fc7700b41eb8',
      kind: 'terrain' as const,
      layer: 'terrain' as const,
      x: 0,
      y: 0,
      zIndex: 0,
      width: 64,
      height: 64,
      traversal: 'neutral' as const,
      notes: '',
    };

    expect(LevelDesignSceneV1Schema.safeParse({ ...scene, schemaVersion: 2 }).success).toBe(false);
    expect(LevelDesignSceneV1Schema.safeParse({ ...scene, extra: true }).success).toBe(false);
    expect(LevelDesignSceneV1Schema.safeParse({ ...scene, elements: [block, block] }).success).toBe(false);
  });

  it('snaps finite coordinates to the nearest grid line', () => {
    expect(snapToGrid(17, 32)).toBe(32);
    expect(snapToGrid(15, 32)).toBe(0);
    expect(snapToGrid(-9, 32)).toBe(-0);
  });
});
