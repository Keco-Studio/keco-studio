import 'server-only';
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { reconcileStoryboard, type StoryboardUpdateDiff } from '@/lib/storyboard-system/reconcile';
import { buildStoryboardSourceSnapshot } from '@/lib/storyboard-system/sourceSnapshot';
import {
  getStoryboard,
  saveStoryboard,
  type StoryboardRow,
} from '@/lib/storyboard-system/storyboardService';
import { readScriptFlow } from './scriptFlowEditingService';

type ImportScope = {
  supabase: SupabaseClient;
  actorUserId: string;
  storyboardId: string;
  scriptLibraryId: string;
};

export type StoryboardImportPreview = {
  diff: StoryboardUpdateDiff;
  fingerprint: string;
  sourceChanged: boolean;
};

export class StoryboardImportChangedError extends Error {
  constructor() {
    super('The Script or Storyboard changed after the import preview');
    this.name = 'StoryboardImportChangedError';
  }
}

async function buildImport(scope: ImportScope) {
  const storyboard = await getStoryboard(scope.supabase, scope.storyboardId);
  const flow = await readScriptFlow({
    supabase: scope.supabase,
    actorUserId: scope.actorUserId,
    projectId: storyboard.project_id,
    libraryId: scope.scriptLibraryId,
  });
  const source = buildStoryboardSourceSnapshot({
    libraryId: scope.scriptLibraryId,
    fingerprint: flow.fingerprint,
    rows: flow.rows,
    characterProfiles: flow.characterProfiles,
  });
  const reconciled = reconcileStoryboard(storyboard.content, source);
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({
      storyboardId: storyboard.id,
      storyboardRevision: storyboard.revision,
      scriptLibraryId: scope.scriptLibraryId,
      scriptFingerprint: flow.fingerprint,
      diff: reconciled.diff,
      candidate: reconciled.candidate,
    }))
    .digest('hex');

  return {
    storyboard,
    candidate: reconciled.candidate,
    preview: {
      diff: reconciled.diff,
      fingerprint,
      sourceChanged:
        storyboard.content.source?.libraryId !== scope.scriptLibraryId
        || storyboard.content.source?.fingerprint !== flow.fingerprint,
    } satisfies StoryboardImportPreview,
  };
}

export async function previewStoryboardImport(
  scope: ImportScope,
): Promise<StoryboardImportPreview> {
  return (await buildImport(scope)).preview;
}

export async function applyStoryboardImport(
  scope: ImportScope & {
    expectedRevision: number;
    expectedFingerprint: string;
  },
): Promise<StoryboardRow> {
  const imported = await buildImport(scope);
  if (
    imported.storyboard.revision !== scope.expectedRevision
    || imported.preview.fingerprint !== scope.expectedFingerprint
  ) {
    throw new StoryboardImportChangedError();
  }

  return saveStoryboard(scope.supabase, {
    storyboardId: imported.storyboard.id,
    revision: imported.storyboard.revision,
    content: imported.candidate,
  });
}
