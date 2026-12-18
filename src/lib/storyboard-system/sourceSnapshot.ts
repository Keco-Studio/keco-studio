import { buildScriptFlowGraph } from '@/lib/script-system/buildScriptFlowGraph';
import {
  flowText,
  type FlowRow,
} from '@/lib/script-system/flow-editing/model';
import { storyboardFromScript } from './reconcile';
import type { StoryboardContent } from './schema';
import type { ScriptCharacterProfile } from '@/lib/script-system/scriptCharacterProfiles';

export function buildStoryboardSourceSnapshot(input: {
  libraryId: string;
  fingerprint: string;
  rows: readonly FlowRow[];
  characterProfiles?: readonly ScriptCharacterProfile[];
}): StoryboardContent {
  const graphRows = input.rows.map((row) =>
    Object.fromEntries(
      Object.entries(row.values).map(([key, value]) => [key, flowText(value)]),
    ),
  );
  const graph = buildScriptFlowGraph(graphRows);
  const scenes = new Map<string, string>();

  for (const node of graph.nodes) {
    const isDefaultOpening = node.label.length === 2
      && node.label.codePointAt(0) === 0x5f00
      && node.label.codePointAt(1) === 0x573a;
    const scene = isDefaultOpening ? 'Opening' : node.label;
    for (const rowIndex of node.rowIndexes) {
      const row = input.rows[rowIndex];
      if (row) scenes.set(row.id, scene);
    }
  }

  return storyboardFromScript(input.rows, scenes, {
    libraryId: input.libraryId,
    dialogueVersion: input.fingerprint,
    flowVersion: input.fingerprint,
    fingerprint: input.fingerprint,
  }, 'Current Script shots', input.characterProfiles);
}
