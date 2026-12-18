import { applyLevelDesignCommand, type LevelDesignCommand } from './editorReducer';
import type { LevelDesignSceneV1 } from './scene';

const HISTORY_LIMIT = 100;

export type EditorHistory = {
  readonly scene: LevelDesignSceneV1;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  execute(command: LevelDesignCommand): EditorHistory;
  undo(): EditorHistory;
  redo(): EditorHistory;
};

function historyState(
  scene: LevelDesignSceneV1,
  past: LevelDesignSceneV1[],
  future: LevelDesignSceneV1[],
): EditorHistory {
  return {
    scene,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    execute(command) {
      const next = applyLevelDesignCommand(scene, command);
      if (next === scene) return this;
      return historyState(next, [...past, scene].slice(-HISTORY_LIMIT), []);
    },
    undo() {
      const previous = past.at(-1);
      if (!previous) return this;
      return historyState(previous, past.slice(0, -1), [scene, ...future].slice(0, HISTORY_LIMIT));
    },
    redo() {
      const next = future[0];
      if (!next) return this;
      return historyState(next, [...past, scene].slice(-HISTORY_LIMIT), future.slice(1));
    },
  };
}

export function createEditorHistory(scene: LevelDesignSceneV1): EditorHistory {
  return historyState(scene, [], []);
}
