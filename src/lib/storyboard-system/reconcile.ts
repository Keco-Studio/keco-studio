import {
  analyzeFlow,
  flowText,
  type FlowRow,
} from '@/lib/script-system/flow-editing/model';
import {
  parseStoryboardContent,
  type StoryboardContent,
  type StoryboardShot,
  type StoryboardSourceSnapshot,
} from './schema';

export type StoryboardUpdateDiff = {
  added: number;
  removed: number;
  invalidated: number;
};

function sourceManagedShot(shot: StoryboardShot) {
  return {
    speaker: shot.speaker,
    dialogue: shot.dialogue,
    branches: shot.branches,
  };
}

export function storyboardFromScript(
  rows: readonly FlowRow[],
  scenes: ReadonlyMap<string, string>,
  source: StoryboardSourceSnapshot,
  name = 'Current Script shots',
): StoryboardContent {
  const { outlets, diagnostics } = analyzeFlow(rows);
  if (diagnostics.length > 0) {
    throw new Error(diagnostics[0].message);
  }

  const branches = new Map<string, StoryboardShot['branches']>();
  for (const outlet of outlets) {
    if (outlet.kind === 'end') continue;
    const list = branches.get(outlet.rowId) ?? [];
    list.push({
      choiceText: outlet.text ?? '',
      targetShotId: outlet.targetRowId ?? null,
    });
    branches.set(outlet.rowId, list);
  }

  return parseStoryboardContent({
    version: 1,
    name,
    directorNotes: '',
    source,
    dialogue: rows.map((row) => ({
      sourceRowId: row.id,
      speaker: flowText(row.values.Name),
      text: flowText(row.values.Content),
      ...(flowText(row.values.Emotion).trim()
        ? { emotion: flowText(row.values.Emotion) }
        : {}),
    })),
    characters: [],
    shots: rows.map((row) => ({
      id: row.id,
      sourceRowId: row.id,
      scene: scenes.get(row.id) || 'Scene',
      speaker: flowText(row.values.Name),
      dialogue: flowText(row.values.Content),
      durationSeconds: 3,
      cameraMovement: 'push-in',
      effects: [],
      branches: branches.get(row.id) ?? [],
    })),
  });
}

function preserveVisualConfiguration(
  existing: StoryboardShot,
  source: StoryboardShot,
): StoryboardShot {
  return {
    ...source,
    id: existing.id,
    scene: existing.scene,
    durationSeconds: existing.durationSeconds,
    cameraMovement: existing.cameraMovement,
    effects: existing.effects,
    ...(existing.artwork ? { artwork: existing.artwork } : {}),
    ...(existing.backdrop ? { backdrop: existing.backdrop } : {}),
    ...(existing.visibleCharacterIds
      ? { visibleCharacterIds: existing.visibleCharacterIds }
      : {}),
  };
}

export function reconcileStoryboard(
  current: StoryboardContent,
  source: StoryboardContent,
): { candidate: StoryboardContent; diff: StoryboardUpdateDiff } {
  const currentBySource = new Map(
    current.shots
      .filter((shot) => shot.sourceRowId)
      .map((shot) => [shot.sourceRowId as string, shot]),
  );
  const nextSourceIds = new Set(
    source.shots.flatMap((shot) => (shot.sourceRowId ? [shot.sourceRowId] : [])),
  );
  const finalIdBySourceShotId = new Map(
    source.shots.map((shot) => [
      shot.id,
      (shot.sourceRowId ? currentBySource.get(shot.sourceRowId)?.id : undefined)
        ?? shot.id,
    ]),
  );

  let added = 0;
  let invalidated = 0;
  const shots = source.shots.map((sourceShot) => {
    const remappedSourceShot = {
      ...sourceShot,
      branches: sourceShot.branches.map((branch) => ({
        ...branch,
        targetShotId: branch.targetShotId === null
          ? null
          : finalIdBySourceShotId.get(branch.targetShotId) ?? branch.targetShotId,
      })),
    };
    const existing = sourceShot.sourceRowId
      ? currentBySource.get(sourceShot.sourceRowId)
      : undefined;
    if (!existing) {
      added += 1;
      return remappedSourceShot;
    }
    if (
      JSON.stringify(sourceManagedShot(existing)) !==
      JSON.stringify(sourceManagedShot(remappedSourceShot))
    ) {
      invalidated += 1;
    }
    return preserveVisualConfiguration(existing, remappedSourceShot);
  });

  const removed = current.shots.filter(
    (shot) => shot.sourceRowId && !nextSourceIds.has(shot.sourceRowId),
  ).length;

  return {
    candidate: parseStoryboardContent({
      ...current,
      dialogue: source.dialogue,
      source: source.source,
      shots,
    }),
    diff: { added, removed, invalidated },
  };
}
