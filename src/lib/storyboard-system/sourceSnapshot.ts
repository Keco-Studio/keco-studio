import { buildScriptFlowGraph } from '@/lib/script-system/buildScriptFlowGraph';
import {
  flowText,
  type FlowRow,
} from '@/lib/script-system/flow-editing/model';
import { storyboardFromScript } from './reconcile';
import type { StoryboardContent } from './schema';

export function buildStoryboardSourceSnapshot(input: {
  libraryId: string;
  fingerprint: string;
  rows: readonly FlowRow[];
}): StoryboardContent {
  const graphRows = input.rows.map((row) =>
    Object.fromEntries(
      Object.entries(row.values).map(([key, value]) => [key, flowText(value)]),
    ),
  );
  const graph = buildScriptFlowGraph(graphRows);
  const scenes = new Map<string, string>();

  for (const node of graph.nodes) {
    const scene = node.label === '开场' ? 'Opening' : node.label;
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
  });
}
