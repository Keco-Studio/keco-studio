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

const MAX_REFERENCE_DIMENSION = 8192;
const MIME_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
} as const;
type ReferenceMimeType = keyof typeof MIME_EXTENSIONS;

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

export class StoryboardCharacterReferenceUploadError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code);
    this.name = 'StoryboardCharacterReferenceUploadError';
  }
}

export class StoryboardCharacterReferenceCleanupError extends Error {
  constructor(
    readonly storyboard: StoryboardRow,
    options?: ErrorOptions,
  ) {
    super('reference_cleanup_failed', options);
    this.name = 'StoryboardCharacterReferenceCleanupError';
  }
}

function safePathSegment(value: string): string {
  return encodeURIComponent(value).replaceAll('%', '_');
}

function referenceMimeType(file: File): ReferenceMimeType {
  const mimeType = canonicalProjectAssetMimeType(file.type);
  if (!mimeType || !(mimeType in MIME_EXTENSIONS) || !projectAssetExtensionMatches(file.name, mimeType)) {
    throw new StoryboardCharacterReferenceUploadError('invalid_reference_file', 400);
  }
  if (file.size < 1) {
    throw new StoryboardCharacterReferenceUploadError('invalid_reference_file', 400);
  }
  if (file.size > projectAssetMaxBytes(mimeType)) {
    throw new StoryboardCharacterReferenceUploadError('reference_too_large', 413);
  }
  return mimeType as ReferenceMimeType;
}

export async function uploadStoryboardCharacterReference(
  input: {
    supabase: SupabaseClient;
    actorUserId: string;
    storyboardId: string;
    characterId: string;
    revision: number;
    file: File;
  },
  dependencies: UploadDependencies = defaultDependencies,
): Promise<StoryboardRow> {
  const mimeType = referenceMimeType(input.file);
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
  const characterIndex = storyboard.content.characters.findIndex(
    (character) => character.id === input.characterId,
  );
  if (characterIndex < 0) throw new StoryboardNotFoundError();

  const bytes = Buffer.from(await input.file.arrayBuffer());
  let metadata: Awaited<ReturnType<typeof inspectProjectGameAssetBytes>>;
  try {
    metadata = await dependencies.inspectProjectGameAssetBytes(mimeType, bytes);
  } catch {
    throw new StoryboardCharacterReferenceUploadError('invalid_reference_file', 400);
  }
  if (!metadata.width || !metadata.height
    || metadata.width > MAX_REFERENCE_DIMENSION
    || metadata.height > MAX_REFERENCE_DIMENSION) {
    throw new StoryboardCharacterReferenceUploadError('invalid_reference_dimensions', 400);
  }

  const path = `${input.actorUserId}/${storyboard.project_id}/storyboards/${storyboard.id}/characters/${safePathSegment(input.characterId)}/${randomUUID()}.${MIME_EXTENSIONS[mimeType]}`;
  let reference;
  try {
    reference = await storeStoryboardImage({
      supabase: input.supabase,
      path,
      image: { bytes, mimeType, width: metadata.width, height: metadata.height },
      projectId: storyboard.project_id,
      storyboardId: storyboard.id,
      entity: { kind: 'character', id: input.characterId },
    }, dependencies);
  } catch (error) {
    if (error instanceof StoryboardAssetStorageError) {
      throw new StoryboardCharacterReferenceUploadError('reference_upload_failed', 502);
    }
    throw error;
  }

  const candidate = structuredClone(storyboard.content);
  const previousPath = candidate.characters[characterIndex].reference?.path;
  candidate.characters[characterIndex] = {
    ...candidate.characters[characterIndex],
    reference,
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
        entity: { kind: 'character', id: input.characterId },
      });
    } catch (cleanupError) {
      console.error('[storyboard-character-reference] rollback cleanup failed', cleanupError);
    }
    throw error;
  }
  if (previousPath && previousPath !== path) {
    try {
      await dependencies.removeStoryboardAsset(input.supabase, {
        path: previousPath,
        projectId: storyboard.project_id,
        storyboardId: storyboard.id,
        entity: { kind: 'character', id: input.characterId },
      });
    } catch (cleanupError) {
      console.error('[storyboard-character-reference] committed cleanup failed', cleanupError);
      throw new StoryboardCharacterReferenceCleanupError(saved, { cause: cleanupError });
    }
  }
  return saved;
}
