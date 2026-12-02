import {
  applyLevelDesignCommand,
  type LevelDesignCommand,
} from '@/features/level-design/model/editorReducer';
import {
  createEmptyLevelDesignScene,
  type TerrainBlock,
} from '@/features/level-design/model/scene';

const block: TerrainBlock = {
  id: '91db99be-a667-4e54-8bc6-fc7700b41eb8',
  kind: 'terrain',
  layer: 'terrain',
  x: 0,
  y: 0,
  zIndex: 0,
  width: 64,
  height: 64,
  traversal: 'neutral',
  notes: '',
};

function apply(command: LevelDesignCommand) {
  return applyLevelDesignCommand(createEmptyLevelDesignScene(), command);
}

describe('Level Design editor reducer', () => {
  it('adds a validated element and ignores a duplicate ID', () => {
    const added = apply({ type: 'add', element: block });
    const duplicate = applyLevelDesignCommand(added, { type: 'add', element: { ...block, x: 96 } });

    expect(added.elements).toEqual([block]);
    expect(duplicate).toBe(added);
  });

  it('adds a brush stroke as one history command', () => {
    const second = { ...block, id: '16730d5d-b16c-4db0-ae4f-6635cdd2d9ef', x: 32 };
    const result = apply({ type: 'add-many', elements: [block, second] });

    expect(result.elements).toEqual([block, second]);
  });

  it('moves terrain on the grid and clamps it inside the page', () => {
    const scene = apply({ type: 'add', element: block });
    const moved = applyLevelDesignCommand(scene, {
      type: 'move',
      ids: [block.id],
      dx: 17,
      dy: 17,
    });
    const clamped = applyLevelDesignCommand(moved, {
      type: 'move',
      ids: [block.id],
      dx: -500,
      dy: -500,
    });

    expect(moved.elements[0]).toMatchObject({ x: 32, y: 32 });
    expect(clamped.elements[0]).toMatchObject({ x: 0, y: 0 });
  });

  it('does not mutate elements on a locked layer', () => {
    const scene = apply({ type: 'add', element: block });
    const locked = applyLevelDesignCommand(scene, {
      type: 'set-layer',
      layer: 'terrain',
      patch: { locked: true },
    });
    const deleted = applyLevelDesignCommand(locked, { type: 'delete', ids: [block.id] });

    expect(deleted).toBe(locked);
    expect(deleted.elements).toEqual([block]);
  });

  it('updates common properties across selected terrain blocks', () => {
    const second = { ...block, id: '16730d5d-b16c-4db0-ae4f-6635cdd2d9ef', x: 96 };
    const scene = applyLevelDesignCommand(
      apply({ type: 'add', element: block }),
      { type: 'add', element: second },
    );

    const updated = applyLevelDesignCommand(scene, {
      type: 'update',
      ids: [block.id, second.id],
      patch: { traversal: 'blocked' },
    });

    expect(updated.elements.map((element) => element.kind === 'terrain' && element.traversal))
      .toEqual(['blocked', 'blocked']);
  });
});
