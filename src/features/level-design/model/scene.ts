import { z } from 'zod';

const FiniteNumber = z.number().finite();
const Coordinate = FiniteNumber.min(-100_000).max(100_000);
const PositiveSize = FiniteNumber.positive().max(100_000);

export const LevelLayerSchema = z.enum(['terrain', 'markers']);
export type LevelLayer = z.infer<typeof LevelLayerSchema>;

export const LevelLayerStateSchema = z.object({
  visible: z.boolean(),
  locked: z.boolean(),
}).strict();
export type LevelLayerState = z.infer<typeof LevelLayerStateSchema>;

const BaseElementSchema = z.object({
  id: z.string().uuid(),
  x: Coordinate,
  y: Coordinate,
  zIndex: z.number().int().min(-10_000).max(10_000),
});

export const TerrainBlockSchema = BaseElementSchema.extend({
  kind: z.literal('terrain'),
  layer: z.literal('terrain'),
  width: PositiveSize,
  height: PositiveSize,
  traversal: z.enum(['neutral', 'passable', 'blocked', 'conditional']),
  notes: z.string().max(500),
}).strict();
export type TerrainBlock = z.infer<typeof TerrainBlockSchema>;

export const MarkerSchema = BaseElementSchema.extend({
  kind: z.literal('marker'),
  layer: z.literal('markers'),
  markerType: z.enum(['spawn', 'player', 'npc', 'door', 'portal']),
  name: z.string().max(160),
  notes: z.string().max(500),
}).strict();
export type LevelMarker = z.infer<typeof MarkerSchema>;

export const TextLabelSchema = BaseElementSchema.extend({
  kind: z.literal('label'),
  layer: z.literal('markers'),
  text: z.string().min(1).max(500),
  fontSize: z.number().int().min(10).max(72),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  anchor: z.object({ x: Coordinate, y: Coordinate }).strict().nullable(),
}).strict();
export type LevelTextLabel = z.infer<typeof TextLabelSchema>;

export const LevelElementSchema = z.discriminatedUnion('kind', [
  TerrainBlockSchema,
  MarkerSchema,
  TextLabelSchema,
]);
export type LevelElement = z.infer<typeof LevelElementSchema>;

export const LevelDesignSceneV1Schema = z.object({
  schemaVersion: z.literal(1),
  size: z.object({ width: PositiveSize, height: PositiveSize }).strict(),
  grid: z.object({ visible: z.boolean(), size: z.number().int().min(8).max(256) }).strict(),
  viewport: z.object({
    zoom: FiniteNumber.min(0.1).max(8),
    panX: Coordinate,
    panY: Coordinate,
  }).strict(),
  layers: z.object({
    terrain: LevelLayerStateSchema,
    markers: LevelLayerStateSchema,
  }).strict(),
  elements: z.array(LevelElementSchema).max(2_000),
}).strict().superRefine((scene, context) => {
  const ids = new Set<string>();
  scene.elements.forEach((element, index) => {
    if (ids.has(element.id)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['elements', index, 'id'],
        message: 'Element IDs must be unique',
      });
    }
    ids.add(element.id);
  });
});

export type LevelDesignSceneV1 = z.infer<typeof LevelDesignSceneV1Schema>;

export function createEmptyLevelDesignScene(): LevelDesignSceneV1 {
  return {
    schemaVersion: 1,
    size: { width: 1600, height: 900 },
    grid: { visible: true, size: 32 },
    viewport: { zoom: 1, panX: 32, panY: 32 },
    layers: {
      terrain: { visible: true, locked: false },
      markers: { visible: true, locked: false },
    },
    elements: [],
  };
}

export function snapToGrid(value: number, gridSize: number): number {
  return Math.round(value / gridSize) * gridSize;
}
