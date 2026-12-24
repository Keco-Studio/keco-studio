import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  finalizeProjectStorage,
  releaseProjectStorage,
  reserveProjectStorage,
} from '@/lib/storageQuota';
import type { StoryboardAssetReference } from '@/lib/storyboard-system/schema';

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
};

const defaultDependencies: StoryboardAssetStorageDependencies = {
  reserveProjectStorage,
  finalizeProjectStorage,
  releaseProjectStorage,
};

export class StoryboardAssetStorageError extends Error {
  constructor(readonly code: 'upload_failed' | 'finalize_failed') {
    super(code);
    this.name = 'StoryboardAssetStorageError';
  }
}

export async function removeStoryboardAsset(
  supabase: SupabaseClient,
  path: string,
): Promise<void> {
  await supabase.storage.from('project-assets').remove([path]).catch(() => undefined);
}

export async function storeStoryboardImage(
  input: {
    supabase: SupabaseClient;
    path: string;
    image: StoryboardImage;
    projectId: string;
    storyboardId: string;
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
  } catch {
    await removeStoryboardAsset(input.supabase, input.path);
    await dependencies.releaseProjectStorage(
      input.supabase,
      reservation.reservationId,
    ).catch(() => undefined);
    throw new StoryboardAssetStorageError('finalize_failed');
  }
  return {
    path: input.path,
    mimeType: input.image.mimeType,
    width: input.image.width,
    height: input.image.height,
  };
}
