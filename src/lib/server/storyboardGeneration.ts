import 'server-only';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  finalizeProjectStorage,
  releaseProjectStorage,
  reserveProjectStorage,
} from '@/lib/storageQuota';
import { completeLlm } from '@/lib/agent/llm-client';
import { storyboardDirectionPrompt } from '@/lib/storyboard-system/prompts';
import {
  animationEffects,
  cameraMovements,
  parseStoryboardContent,
  type StoryboardContent,
  type StoryboardAssetReference,
} from '@/lib/storyboard-system/schema';
import {
  getStoryboard,
  saveStoryboard,
  StoryboardConflictError,
  type StoryboardRow,
} from '@/lib/storyboard-system/storyboardService';
import {
  generateCharacterProfiles,
  generateCharacterReference,
  generateShotArtwork,
  type GeneratedStoryboardImage,
} from './storyboardArtwork';

const directionSchema = z.object({
  id: z.string().min(1),
  cameraMovement: z.enum(cameraMovements),
  durationSeconds: z.number().int().min(1).max(60),
  effects: z.array(z.enum(animationEffects)).max(animationEffects.length),
});

export type StoryboardDirection = z.infer<typeof directionSchema>;
export type StoryboardGenerationAction =
  | { action: 'directions'; revision: number; brief: string }
  | { action: 'character-profile'; revision: number; brief: string }
  | { action: 'character-reference'; revision: number; characterId: string }
  | { action: 'shot-artwork'; revision: number; shotId: string; brief: string };

export class StoryboardGenerationError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = 'StoryboardGenerationError';
  }
}

export async function generateStoryboardDirections(
  content: StoryboardContent,
  brief: string,
  signal: AbortSignal,
): Promise<StoryboardDirection[]> {
  const promptContent = {
    direction: brief,
    shots: content.shots.map((shot) => ({
      id: shot.id,
      scene: shot.scene,
      speaker: shot.speaker,
      dialogue: shot.dialogue,
      branches: shot.branches,
    })),
  };
  const result = await completeLlm([
    { role: 'system', content: storyboardDirectionPrompt },
    { role: 'user', content: JSON.stringify(promptContent) },
  ], {
    signal,
    maxCompletionTokens: 8000,
    ...(new URL(process.env.LLM_API_URL || 'https://api.deepseek.com').hostname === 'api.deepseek.com'
      ? { thinking: 'disabled' as const }
      : {}),
  });
  const directions = z.object({ shots: z.array(directionSchema) }).parse(
    JSON.parse(result.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')),
  ).shots;
  const ids = new Set(directions.map((item) => item.id));
  if (directions.length !== content.shots.length
    || ids.size !== directions.length
    || content.shots.some((shot) => !ids.has(shot.id))) {
    throw new StoryboardGenerationError('The model did not return every shot', 502);
  }
  return directions;
}

type GenerationDependencies = {
  getStoryboard: typeof getStoryboard;
  saveStoryboard: typeof saveStoryboard;
  generateDirections: typeof generateStoryboardDirections;
  generateCharacterProfiles: typeof generateCharacterProfiles;
  generateCharacterReference: typeof generateCharacterReference;
  generateShotArtwork: typeof generateShotArtwork;
  reserveProjectStorage: typeof reserveProjectStorage;
  finalizeProjectStorage: typeof finalizeProjectStorage;
  releaseProjectStorage: typeof releaseProjectStorage;
};

const defaultDependencies: GenerationDependencies = {
  getStoryboard,
  saveStoryboard,
  generateDirections: generateStoryboardDirections,
  generateCharacterProfiles,
  generateCharacterReference,
  generateShotArtwork,
  reserveProjectStorage,
  finalizeProjectStorage,
  releaseProjectStorage,
};

function safePathSegment(value: string) {
  return encodeURIComponent(value).replaceAll('%', '_');
}

async function uploadImage(
  supabase: SupabaseClient,
  path: string,
  image: GeneratedStoryboardImage,
  scope: {
    actorUserId: string;
    projectId: string;
    storyboardId: string;
  },
  dependencies: Pick<GenerationDependencies,
    'reserveProjectStorage' | 'finalizeProjectStorage' | 'releaseProjectStorage'>,
): Promise<StoryboardAssetReference> {
  const reservation = await dependencies.reserveProjectStorage(supabase, {
    projectId: scope.projectId,
    bucketId: 'project-assets',
    objectPath: path,
    expectedBytes: image.bytes.byteLength,
    displayName: path.slice(path.lastIndexOf('/') + 1),
    mimeType: image.mimeType,
    sourceKind: 'project_asset',
    sourceEntityId: scope.storyboardId,
  });
  const { error } = await supabase.storage.from('project-assets').upload(
    path,
    image.bytes,
    { contentType: image.mimeType, upsert: false },
  );
  if (error) {
    await dependencies.releaseProjectStorage(
      supabase,
      reservation.reservationId,
    ).catch(() => undefined);
    throw new StoryboardGenerationError('Could not store generated artwork', 502);
  }
  try {
    await dependencies.finalizeProjectStorage(supabase, {
      reservationId: reservation.reservationId,
      actualBytes: image.bytes.byteLength,
      sourceEntityId: scope.storyboardId,
    });
  } catch {
    await removeImage(supabase, path);
    await dependencies.releaseProjectStorage(
      supabase,
      reservation.reservationId,
    ).catch(() => undefined);
    throw new StoryboardGenerationError('Could not finalize generated artwork', 502);
  }
  return {
    path,
    mimeType: image.mimeType,
    width: image.width,
    height: image.height,
  };
}

async function removeImage(supabase: SupabaseClient, path: string) {
  await supabase.storage.from('project-assets').remove([path]).catch(() => undefined);
}

export async function generateStoryboardAction(
  scope: {
    supabase: SupabaseClient;
    actorUserId: string;
    storyboardId: string;
    signal: AbortSignal;
  },
  action: StoryboardGenerationAction,
  dependencies: GenerationDependencies = defaultDependencies,
): Promise<StoryboardRow> {
  const storyboard = await dependencies.getStoryboard(scope.supabase, scope.storyboardId);
  if (storyboard.revision !== action.revision) throw new StoryboardConflictError();
  const candidate = structuredClone(storyboard.content);
  let uploadedPath: string | undefined;
  let previousPath: string | undefined;

  if (action.action === 'directions') {
    const directions = await dependencies.generateDirections(candidate, action.brief, scope.signal);
    const byId = new Map(directions.map((item) => [item.id, item]));
    candidate.shots = candidate.shots.map((shot) => ({ ...shot, ...byId.get(shot.id)! }));
  } else if (action.action === 'character-profile') {
    candidate.characters = await dependencies.generateCharacterProfiles(
      candidate,
      action.brief,
      scope.signal,
    );
  } else if (action.action === 'character-reference') {
    const index = candidate.characters.findIndex((item) => item.id === action.characterId);
    if (index < 0) throw new StoryboardGenerationError('Character not found', 404);
    const image = await dependencies.generateCharacterReference(
      candidate,
      action.characterId,
      { projectId: storyboard.project_id, actorUserId: scope.actorUserId },
      scope.signal,
    );
    const path = `${scope.actorUserId}/${storyboard.project_id}/storyboards/${storyboard.id}/characters/${safePathSegment(action.characterId)}/${randomUUID()}.png`;
    const reference = await uploadImage(scope.supabase, path, image, {
      actorUserId: scope.actorUserId,
      projectId: storyboard.project_id,
      storyboardId: storyboard.id,
    }, dependencies);
    uploadedPath = path;
    previousPath = candidate.characters[index].reference?.path;
    candidate.characters[index] = { ...candidate.characters[index], reference };
  } else {
    const index = candidate.shots.findIndex((item) => item.id === action.shotId);
    if (index < 0) throw new StoryboardGenerationError('Shot not found', 404);
    const generated = await dependencies.generateShotArtwork(
      candidate,
      action.shotId,
      action.brief,
      { projectId: storyboard.project_id, actorUserId: scope.actorUserId },
      scope.signal,
    );
    const path = `${scope.actorUserId}/${storyboard.project_id}/storyboards/${storyboard.id}/shots/${safePathSegment(action.shotId)}/${randomUUID()}.png`;
    const artwork = await uploadImage(scope.supabase, path, generated.image, {
      actorUserId: scope.actorUserId,
      projectId: storyboard.project_id,
      storyboardId: storyboard.id,
    }, dependencies);
    uploadedPath = path;
    previousPath = candidate.shots[index].artwork?.path;
    candidate.shots[index] = {
      ...candidate.shots[index],
      artwork,
      visibleCharacterIds: generated.visibleCharacterIds,
    };
  }

  try {
    const saved = await dependencies.saveStoryboard(scope.supabase, {
      storyboardId: storyboard.id,
      revision: storyboard.revision,
      content: parseStoryboardContent(candidate),
    });
    if (previousPath && previousPath !== uploadedPath) {
      await removeImage(scope.supabase, previousPath);
    }
    return saved;
  } catch (error) {
    if (uploadedPath) await removeImage(scope.supabase, uploadedPath);
    throw error;
  }
}
