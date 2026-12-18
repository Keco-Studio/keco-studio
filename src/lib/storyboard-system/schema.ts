import { z } from 'zod';

export const cameraMovements = [
  'static',
  'push-in',
  'pull-back',
  'pan-left',
  'pan-right',
  'tilt-up',
] as const;

export const animationEffects = [
  'fade-in',
  'character-entrance',
  'camera-shake',
  'fade-to-dark',
] as const;

const assetReferenceSchema = z.object({
  path: z.string().trim().min(1).max(1024),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  width: z.number().int().positive().max(8192).optional(),
  height: z.number().int().positive().max(8192).optional(),
});

const branchSchema = z.object({
  choiceText: z.string().max(500),
  targetShotId: z.string().min(1).nullable(),
});

const shotSchema = z.object({
  id: z.string().min(1).max(200),
  sourceRowId: z.string().min(1).max(200).nullable().default(null),
  scene: z.string().max(500),
  speaker: z.string().max(200),
  dialogue: z.string().max(20_000),
  durationSeconds: z.number().int().min(1).max(60),
  cameraMovement: z.enum(cameraMovements),
  effects: z.array(z.enum(animationEffects)).max(animationEffects.length),
  artwork: assetReferenceSchema.optional(),
  backdrop: assetReferenceSchema.optional(),
  visibleCharacterIds: z.array(z.string().min(1).max(200)).max(12).optional(),
  branches: z.array(branchSchema).max(100),
});

const dialogueLineSchema = z.object({
  sourceRowId: z.string().min(1).max(200),
  speaker: z.string().max(200),
  text: z.string().max(20_000),
  emotion: z.string().max(200).optional(),
});

const characterSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().trim().min(1).max(100),
  appearance: z.string().max(4000),
  reference: assetReferenceSchema.optional(),
});

const sourceSnapshotSchema = z.object({
  libraryId: z.string().uuid(),
  dialogueVersion: z.string().min(1).max(500),
  flowVersion: z.string().min(1).max(500),
  fingerprint: z.string().min(1).max(500),
});

export const storyboardContentSchema = z
  .object({
    version: z.literal(1),
    name: z.string().trim().min(1).max(100),
    directorNotes: z.string().max(1000).default(''),
    dialogue: z.array(dialogueLineSchema).max(5000).default([]),
    characters: z.array(characterSchema).max(64).default([]),
    shots: z.array(shotSchema).max(5000).default([]),
    source: sourceSnapshotSchema.nullable().default(null),
  })
  .superRefine((content, context) => {
    const shotIds = new Set<string>();
    for (const [index, shot] of content.shots.entries()) {
      if (shotIds.has(shot.id)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['shots', index, 'id'],
          message: 'Shot identities must be unique',
        });
      }
      shotIds.add(shot.id);
    }
    for (const [shotIndex, shot] of content.shots.entries()) {
      for (const [branchIndex, branch] of shot.branches.entries()) {
        if (branch.targetShotId !== null && !shotIds.has(branch.targetShotId)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['shots', shotIndex, 'branches', branchIndex, 'targetShotId'],
            message: 'Branch targets must reference a shot in this Storyboard',
          });
        }
      }
      if (
        shot.branches.length > 1 &&
        shot.branches.some((branch) => !branch.choiceText.trim())
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['shots', shotIndex, 'branches'],
          message: 'Each option in a multi-branch shot needs choice text',
        });
      }
    }
  });

export type StoryboardContent = z.infer<typeof storyboardContentSchema>;
export type StoryboardShot = StoryboardContent['shots'][number];
export type StoryboardAssetReference = z.infer<typeof assetReferenceSchema>;
export type StoryboardSourceSnapshot = NonNullable<StoryboardContent['source']>;

export function parseStoryboardContent(input: unknown): StoryboardContent {
  const content = storyboardContentSchema.parse(input);
  return {
    ...content,
    shots: content.shots.map((shot) => ({
      ...shot,
      durationSeconds: 3,
      cameraMovement: 'static',
      effects: ['fade-in'],
    })),
  };
}
