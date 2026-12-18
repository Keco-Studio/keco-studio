import {
  LevelElementSchema,
  type LevelDesignSceneV1,
  type LevelElement,
  type LevelLayer,
  type LevelLayerState,
  snapToGrid,
} from './scene';

export type LevelElementPatch = Partial<Omit<LevelElement, 'id' | 'kind' | 'layer'>>;

export type LevelDesignCommand =
  | { type: 'add'; element: LevelElement }
  | { type: 'add-many'; elements: LevelElement[] }
  | { type: 'move'; ids: string[]; dx: number; dy: number }
  | { type: 'resize'; id: string; x: number; y: number; width: number; height: number }
  | { type: 'update'; ids: string[]; patch: LevelElementPatch }
  | { type: 'delete'; ids: string[] }
  | { type: 'set-layer'; layer: LevelLayer; patch: Partial<LevelLayerState> }
  | { type: 'set-grid-visible'; visible: boolean };

function extent(element: LevelElement): { width: number; height: number } {
  if (element.kind === 'terrain') return { width: element.width, height: element.height };
  return { width: 0, height: 0 };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), Math.max(minimum, maximum));
}

function layerUnlocked(scene: LevelDesignSceneV1, element: LevelElement): boolean {
  return !scene.layers[element.layer].locked;
}

export function applyLevelDesignCommand(
  scene: LevelDesignSceneV1,
  command: LevelDesignCommand,
): LevelDesignSceneV1 {
  if (command.type === 'add') {
    if (scene.elements.some((element) => element.id === command.element.id)) return scene;
    const parsed = LevelElementSchema.safeParse(command.element);
    if (!parsed.success || scene.layers[parsed.data.layer].locked) return scene;
    return { ...scene, elements: [...scene.elements, parsed.data] };
  }

  if (command.type === 'add-many') {
    const additions = command.elements.filter((element) => {
      if (scene.elements.some((existing) => existing.id === element.id)) return false;
      const parsed = LevelElementSchema.safeParse(element);
      return parsed.success && !scene.layers[parsed.data.layer].locked;
    });
    if (!additions.length) return scene;
    return { ...scene, elements: [...scene.elements, ...additions] };
  }

  if (command.type === 'set-layer') {
    const current = scene.layers[command.layer];
    const next = { ...current, ...command.patch };
    if (next.visible === current.visible && next.locked === current.locked) return scene;
    return { ...scene, layers: { ...scene.layers, [command.layer]: next } };
  }

  if (command.type === 'set-grid-visible') {
    if (scene.grid.visible === command.visible) return scene;
    return { ...scene, grid: { ...scene.grid, visible: command.visible } };
  }

  const ids = new Set(command.type === 'resize' ? [command.id] : command.ids);
  let changed = false;
  const elements = scene.elements.flatMap((element): LevelElement[] => {
    if (!ids.has(element.id) || !layerUnlocked(scene, element)) return [element];

    if (command.type === 'delete') {
      changed = true;
      return [];
    }

    if (command.type === 'move') {
      const size = extent(element);
      const x = clamp(
        snapToGrid(element.x + command.dx, scene.grid.size),
        0,
        scene.size.width - size.width,
      );
      const y = clamp(
        snapToGrid(element.y + command.dy, scene.grid.size),
        0,
        scene.size.height - size.height,
      );
      if (x === element.x && y === element.y) return [element];
      changed = true;
      return [{ ...element, x, y }];
    }

    if (command.type === 'resize') {
      if (element.kind !== 'terrain') return [element];
      const x = clamp(snapToGrid(command.x, scene.grid.size), 0, scene.size.width - scene.grid.size);
      const y = clamp(snapToGrid(command.y, scene.grid.size), 0, scene.size.height - scene.grid.size);
      const width = clamp(snapToGrid(command.width, scene.grid.size), scene.grid.size, scene.size.width - x);
      const height = clamp(snapToGrid(command.height, scene.grid.size), scene.grid.size, scene.size.height - y);
      if (x === element.x && y === element.y && width === element.width && height === element.height) return [element];
      changed = true;
      return [{ ...element, x, y, width, height }];
    }

    const parsed = LevelElementSchema.safeParse({ ...element, ...command.patch });
    if (!parsed.success || JSON.stringify(parsed.data) === JSON.stringify(element)) return [element];
    changed = true;
    return [parsed.data];
  });

  return changed ? { ...scene, elements } : scene;
}
