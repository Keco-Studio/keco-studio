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
import type { ScriptCharacterProfile } from '@/lib/script-system/scriptCharacterProfiles';

export type StoryboardUpdateDiff = {
  added: number;
  removed: number;
  invalidated: number;
};

function characterKey(name: string) {
  return name.trim().toLocaleLowerCase();
}

function stableCharacterId(name: string) {
  let hash = 2166136261;
  for (const character of name) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return `character-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function scriptCharacters(
  rows: readonly FlowRow[],
  profiles: readonly ScriptCharacterProfile[] = [],
): StoryboardContent['characters'] {
  const result = new Map<string, StoryboardContent['characters'][number]>();
  for (const profile of profiles) {
    const name = profile.name.trim();
    const key = characterKey(name);
    if (!name || key === 'narrator') continue;
    result.set(key, {
      id: stableCharacterId(name),
      name,
      appearance: profile.description.trim(),
    });
  }
  for (const row of rows) {
    const name = flowText(row.values.Name).trim();
    const key = characterKey(name);
    if (!name || key === 'narrator' || result.has(key)) continue;
    result.set(key, { id: stableCharacterId(name), name, appearance: '' });
  }
  return [...result.values()];
}

export function mergeScriptCharacters(
  current: StoryboardContent['characters'],
  source: StoryboardContent['characters'],
) {
  const currentKeys = new Set(current.map((character) => characterKey(character.name)));
  return [
    ...current,
    ...source.filter((character) => !currentKeys.has(characterKey(character.name))),
  ];
}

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
  profiles: readonly ScriptCharacterProfile[] = [],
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
    characters: scriptCharacters(rows, profiles),
    shots: rows.map((row) => ({
      id: row.id,
      sourceRowId: row.id,
      scene: scenes.get(row.id) || 'Scene',
      speaker: flowText(row.values.Name),
      dialogue: flowText(row.values.Content),
      durationSeconds: 3,
      cameraMovement: 'static',
      effects: ['fade-in'],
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
    durationSeconds: 3,
    cameraMovement: 'static',
    effects: ['fade-in'],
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
      characters: mergeScriptCharacters(current.characters, source.characters),
      source: source.source,
      shots,
    }),
    diff: { added, removed, invalidated },
  };
}
