import { createEditorHistory } from '@/features/level-design/model/editorHistory';
import { createEmptyLevelDesignScene, type TerrainBlock } from '@/features/level-design/model/scene';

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

describe('Level Design editor history', () => {
  it('undoes and redoes committed scene commands', () => {
    const initial = createEditorHistory(createEmptyLevelDesignScene());
    const added = initial.execute({ type: 'add', element: block });
    const undone = added.undo();
    const redone = undone.redo();

    expect(added.scene.elements).toEqual([block]);
    expect(undone.scene.elements).toEqual([]);
    expect(undone.canRedo).toBe(true);
    expect(redone.scene.elements).toEqual([block]);
  });

  it('clears redo when a new command follows undo', () => {
    const history = createEditorHistory(createEmptyLevelDesignScene())
      .execute({ type: 'add', element: block })
      .undo()
      .execute({ type: 'set-grid-visible', visible: false });

    expect(history.canRedo).toBe(false);
    expect(history.scene.grid.visible).toBe(false);
  });

  it('does not add no-op commands to history', () => {
    const history = createEditorHistory(createEmptyLevelDesignScene());
    const next = history.execute({ type: 'delete', ids: ['missing'] });

    expect(next).toBe(history);
    expect(next.canUndo).toBe(false);
  });
});
