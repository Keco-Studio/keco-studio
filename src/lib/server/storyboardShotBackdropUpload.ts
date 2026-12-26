import 'server-only';

import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getUserProjectRole, AuthorizationError } from '@/lib/services/authorizationService';
import {
  canonicalProjectAssetMimeType,
  projectAssetExtensionMatches,
  projectAssetMaxBytes,
} from '@/lib/services/projectAssetUploadContract';
import { inspectProjectGameAssetBytes } from '@/lib/server/projectGameAssetUpload';
import {
  finalizeProjectStorage,
  releaseProjectStorage,
  reserveProjectStorage,
} from '@/lib/storageQuota';
import { parseStoryboardContent } from '@/lib/storyboard-system/schema';
import {
  getStoryboard,
  saveStoryboard,
  StoryboardConflictError,
  StoryboardNotFoundError,
  StoryboardPermissionError,
  type StoryboardRow,
} from '@/lib/storyboard-system/storyboardService';
import {
  removeStoryboardAsset,
  storeStoryboardImage,
  StoryboardAssetStorageError,
} from './storyboardAssetStorage';

const MAX_BACKDROP_DIMENSION = 8192;
const MIME_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
} as const;
type BackdropMimeType = keyof typeof MIME_EXTENSIONS;

type UploadDependencies = {
  getStoryboard: typeof getStoryboard;
  saveStoryboard: typeof saveStoryboard;
  getUserProjectRole: typeof getUserProjectRole;
  inspectProjectGameAssetBytes: typeof inspectProjectGameAssetBytes;
  reserveProjectStorage: typeof reserveProjectStorage;
  finalizeProjectStorage: typeof finalizeProjectStorage;
  releaseProjectStorage: typeof releaseProjectStorage;
  removeStoryboardAsset: typeof removeStoryboardAsset;
};

const defaultDependencies: UploadDependencies = {
  getStoryboard,
  saveStoryboard,
  getUserProjectRole,
  inspectProjectGameAssetBytes,
  reserveProjectStorage,
  finalizeProjectStorage,
  releaseProjectStorage,
  removeStoryboardAsset,
};

export class StoryboardShotBackdropUploadError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code);
    this.name = 'StoryboardShotBackdropUploadError';
  }
}

export class StoryboardShotBackdropCleanupError extends Error {
  constructor(readonly storyboard: StoryboardRow, options?: ErrorOptions) {
    super('backdrop_cleanup_failed', options);
    this.name = 'StoryboardShotBackdropCleanupError';
  }
}

function safePathSegment(value: string): string {
  return encodeURIComponent(value).replaceAll('%', '_');
}

function backdropMimeType(file: File): BackdropMimeType {
  const mimeType = canonicalProjectAssetMimeType(file.type);
  if (!mimeType || !(mimeType in MIME_EXTENSIONS)
    || !projectAssetExtensionMatches(file.name, mimeType) || file.size < 1) {
    throw new StoryboardShotBackdropUploadError('invalid_backdrop_file', 400);
  }
  if (file.size > projectAssetMaxBytes(mimeType)) {
    throw new StoryboardShotBackdropUploadError('backdrop_too_large', 413);
  }
  return mimeType as BackdropMimeType;
}

export async function uploadStoryboardShotBackdrop(
  input: {
    supabase: SupabaseClient;
    actorUserId: string;
    storyboardId: string;
    shotId: string;
    revision: number;
    file: File;
  },
  dependencies: UploadDependencies = defaultDependencies,
): Promise<StoryboardRow> {
  const mimeType = backdropMimeType(input.file);
  const storyboard = await dependencies.getStoryboard(input.supabase, input.storyboardId);
  try {
    const { role } = await dependencies.getUserProjectRole(
      input.supabase,
      storyboard.project_id,
      input.actorUserId,
    );
    if (role === 'viewer') throw new StoryboardPermissionError();
  } catch (error) {
    if (error instanceof StoryboardPermissionError) throw error;
    if (error instanceof AuthorizationError) throw new StoryboardPermissionError();
    throw error;
  }
  if (storyboard.revision !== input.revision) throw new StoryboardConflictError();
  const shotIndex = storyboard.content.shots.findIndex((shot) => shot.id === input.shotId);
  if (shotIndex < 0) throw new StoryboardNotFoundError();

  const bytes = Buffer.from(await input.file.arrayBuffer());
  let metadata: Awaited<ReturnType<typeof inspectProjectGameAssetBytes>>;
  try {
    metadata = await dependencies.inspectProjectGameAssetBytes(mimeType, bytes);
  } catch {
    throw new StoryboardShotBackdropUploadError('invalid_backdrop_file', 400);
  }
  if (!metadata.width || !metadata.height
    || metadata.width > MAX_BACKDROP_DIMENSION
    || metadata.height > MAX_BACKDROP_DIMENSION) {
    throw new StoryboardShotBackdropUploadError('invalid_backdrop_dimensions', 400);
  }

  const path = `${input.actorUserId}/${storyboard.project_id}/storyboards/${storyboard.id}/shots/${safePathSegment(input.shotId)}/backdrops/${randomUUID()}.${MIME_EXTENSIONS[mimeType]}`;
  let backdrop;
  try {
    backdrop = await storeStoryboardImage({
      supabase: input.supabase,
      path,
      image: { bytes, mimeType, width: metadata.width, height: metadata.height },
      projectId: storyboard.project_id,
      storyboardId: storyboard.id,
      entity: { kind: 'shot', id: input.shotId },
    }, dependencies);
  } catch (error) {
    if (error instanceof StoryboardAssetStorageError) {
      throw new StoryboardShotBackdropUploadError('backdrop_upload_failed', 502);
    }
    throw error;
  }

  const candidate = structuredClone(storyboard.content);
  const previousPaths = [
    candidate.shots[shotIndex].backdrop?.path,
    candidate.shots[shotIndex].artwork?.path,
  ].filter((value): value is string => Boolean(value) && value !== path);
  candidate.shots[shotIndex] = {
    ...candidate.shots[shotIndex],
    artwork: undefined,
    backdrop,
  };
  let saved: StoryboardRow;
  try {
    saved = await dependencies.saveStoryboard(input.supabase, {
      storyboardId: storyboard.id,
      revision: input.revision,
      content: parseStoryboardContent(candidate),
    });
  } catch (error) {
    try {
      await dependencies.removeStoryboardAsset(input.supabase, {
        path,
        projectId: storyboard.project_id,
        storyboardId: storyboard.id,
        entity: { kind: 'shot', id: input.shotId },
      });
    } catch (cleanupError) {
      console.error('[storyboard-shot-backdrop] rollback cleanup failed', cleanupError);
    }
    throw error;
  }
  for (const previousPath of new Set(previousPaths)) {
    try {
      await dependencies.removeStoryboardAsset(input.supabase, {
        path: previousPath,
        projectId: storyboard.project_id,
        storyboardId: storyboard.id,
        entity: { kind: 'shot', id: input.shotId },
      });
    } catch (cleanupError) {
      console.error('[storyboard-shot-backdrop] committed cleanup failed', cleanupError);
      throw new StoryboardShotBackdropCleanupError(saved, { cause: cleanupError });
    }
  }
  return saved;
}
