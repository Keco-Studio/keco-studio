import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  finalizeProjectStorage,
  releaseProjectStorage,
  reserveProjectStorage,
} from '@/lib/storageQuota';
import {
  parseStoryboardContent,
  type StoryboardAssetReference,
} from '@/lib/storyboard-system/schema';
import { deleteAccountedStorageFileAsService } from './projectDeletion';
import { getSupabaseServiceRoleClient } from './supabaseServiceRole';

type StoryboardImage = {
  bytes: Buffer;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  width: number;
  height: number;
};

type StoryboardAssetStorageDependencies = {
  reserveProjectStorage: typeof reserveProjectStorage;
  finalizeProjectStorage: typeof finalizeProjectStorage;
  releaseProjectStorage: typeof releaseProjectStorage;
  removeStoryboardAsset: typeof removeStoryboardAsset;
};

const defaultDependencies: StoryboardAssetStorageDependencies = {
  reserveProjectStorage,
  finalizeProjectStorage,
  releaseProjectStorage,
  removeStoryboardAsset,
};

export class StoryboardAssetStorageError extends Error {
  constructor(
    readonly code: 'upload_failed' | 'finalize_failed',
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = 'StoryboardAssetStorageError';
  }
}

export type StoryboardAssetRemoval = {
  path: string;
  projectId: string;
  storyboardId: string;
  reservationId?: string;
  entity: {
    kind: 'shot' | 'character';
    id: string;
  };
};

export class StoryboardAssetProvenanceError extends Error {
  constructor(message = 'Storyboard asset provenance could not be verified') {
    super(message);
    this.name = 'StoryboardAssetProvenanceError';
  }
}

function safePathSegment(value: string): string {
  return encodeURIComponent(value).replaceAll('%', '_');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const UUID_PATH_SEGMENT = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

function hasExpectedNamespace(input: StoryboardAssetRemoval): boolean {
  const prefix = `${UUID_PATH_SEGMENT}/${escapeRegExp(input.projectId)}/storyboards/${escapeRegExp(input.storyboardId)}`;
  const entityId = escapeRegExp(safePathSegment(input.entity.id));
  const suffix = input.entity.kind === 'character'
    ? `/characters/${entityId}/${UUID_PATH_SEGMENT}\\.(?:png|jpg|webp)`
    : `/shots/${entityId}/(?:backdrops/${UUID_PATH_SEGMENT}\\.(?:png|jpg|webp)|${UUID_PATH_SEGMENT}\\.png)`;
  return new RegExp(`^${prefix}${suffix}$`, 'i').test(input.path);
}

function contentReferencesPath(content: unknown, path: string): boolean {
  const parsed = parseStoryboardContent(content);
  return parsed.characters.some((character) => character.reference?.path === path)
    || parsed.shots.some((shot) => shot.artwork?.path === path || shot.backdrop?.path === path);
}

export async function removeStoryboardAsset(
  _supabase: SupabaseClient,
  input: StoryboardAssetRemoval,
): Promise<void> {
  if (!hasExpectedNamespace(input)) throw new StoryboardAssetProvenanceError();

  const serviceClient = getSupabaseServiceRoleClient();
  const registryResult = await serviceClient
    .from('project_storage_files')
    .select('id, project_id, owner_id, bucket_id, object_path, source_kind, source_entity_id, lifecycle_status')
    .eq('bucket_id', 'project-assets')
    .eq('object_path', input.path)
    .maybeSingle();
  if (registryResult.error) throw new Error(registryResult.error.message);
  const file = registryResult.data as Record<string, unknown> | null;
  if (file && (
    typeof file.id !== 'string'
    || typeof file.owner_id !== 'string'
    || file.project_id !== input.projectId
    || file.bucket_id !== 'project-assets'
    || file.object_path !== input.path
    || file.source_kind !== 'project_asset'
    || file.source_entity_id !== input.storyboardId
    || file.lifecycle_status !== 'active'
  )) {
    throw new StoryboardAssetProvenanceError();
  }

  if (file) {
    const locationsResult = await serviceClient
      .from('project_storage_file_locations')
      .select('file_id, project_id, owner_id, source_kind, source_entity_id')
      .eq('file_id', file.id);
    if (locationsResult.error) throw new Error(locationsResult.error.message);
    const locations = Array.isArray(locationsResult.data) ? locationsResult.data : [];
    if (locations.length !== 1 || locations.some((value) => {
      const location = value as Record<string, unknown>;
      return location.file_id !== file.id
        || location.project_id !== input.projectId
        || location.owner_id !== file.owner_id
        || location.source_kind !== 'project_asset'
        || location.source_entity_id !== input.storyboardId;
    })) {
      throw new StoryboardAssetProvenanceError();
    }
  } else {
    if (!input.reservationId) throw new StoryboardAssetProvenanceError();
    const reservationResult = await serviceClient
      .from('storage_upload_reservations')
      .select('id, project_id, requested_by, bucket_id, object_path, source_kind, source_entity_id, status')
      .eq('id', input.reservationId)
      .maybeSingle();
    if (reservationResult.error) throw new Error(reservationResult.error.message);
    const reservation = reservationResult.data as Record<string, unknown> | null;
    if (
      !reservation
      || reservation.id !== input.reservationId
      || reservation.project_id !== input.projectId
      || reservation.requested_by !== input.path.split('/')[0]
      || reservation.bucket_id !== 'project-assets'
      || reservation.object_path !== input.path
      || reservation.source_kind !== 'project_asset'
      || reservation.source_entity_id !== input.storyboardId
      || reservation.status !== 'pending'
    ) {
      throw new StoryboardAssetProvenanceError();
    }
  }

  const storyboardsResult = await serviceClient
    .from('storyboards')
    .select('id, content')
    .eq('project_id', input.projectId);
  if (storyboardsResult.error) throw new Error(storyboardsResult.error.message);
  const storyboards = Array.isArray(storyboardsResult.data) ? storyboardsResult.data : [];
  if (storyboards.some((value) => contentReferencesPath(
    (value as Record<string, unknown>).content,
    input.path,
  ))) {
    throw new StoryboardAssetProvenanceError('Storyboard asset is still referenced');
  }

  await deleteAccountedStorageFileAsService({
    bucketId: 'project-assets',
    objectPath: input.path,
    serviceClient,
  });
}

export async function storeStoryboardImage(
  input: {
    supabase: SupabaseClient;
    path: string;
    image: StoryboardImage;
    projectId: string;
    storyboardId: string;
    entity: StoryboardAssetRemoval['entity'];
  },
  dependencies: StoryboardAssetStorageDependencies = defaultDependencies,
): Promise<StoryboardAssetReference> {
  const reservation = await dependencies.reserveProjectStorage(input.supabase, {
    projectId: input.projectId,
    bucketId: 'project-assets',
    objectPath: input.path,
    expectedBytes: input.image.bytes.byteLength,
    displayName: input.path.slice(input.path.lastIndexOf('/') + 1),
    mimeType: input.image.mimeType,
    sourceKind: 'project_asset',
    sourceEntityId: input.storyboardId,
  });
  const { error } = await input.supabase.storage.from('project-assets').upload(
    input.path,
    input.image.bytes,
    { contentType: input.image.mimeType, upsert: false },
  );
  if (error) {
    await dependencies.releaseProjectStorage(
      input.supabase,
      reservation.reservationId,
    ).catch(() => undefined);
    throw new StoryboardAssetStorageError('upload_failed');
  }
  try {
    await dependencies.finalizeProjectStorage(input.supabase, {
      reservationId: reservation.reservationId,
      actualBytes: input.image.bytes.byteLength,
      sourceEntityId: input.storyboardId,
    });
  } catch (error) {
    try {
      await dependencies.removeStoryboardAsset(input.supabase, {
        path: input.path,
        projectId: input.projectId,
        storyboardId: input.storyboardId,
        entity: input.entity,
        reservationId: reservation.reservationId,
      });
    } catch (cleanupError) {
      console.error('[storyboard-asset-storage] rollback cleanup failed', cleanupError);
    }
    await dependencies.releaseProjectStorage(
      input.supabase,
      reservation.reservationId,
    ).catch(() => undefined);
    throw new StoryboardAssetStorageError('finalize_failed', { cause: error });
  }
  return {
    path: input.path,
    mimeType: input.image.mimeType,
    width: input.image.width,
    height: input.image.height,
  };
}
