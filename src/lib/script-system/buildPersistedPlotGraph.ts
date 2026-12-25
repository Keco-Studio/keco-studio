import type { FlowGraph } from './buildScriptFlowGraph';
import { parseStoryPlotPlan } from '@/lib/story-plot/schema';
import { validateStoryPlotPlan } from '@/lib/story-plot/validator';
import { reconcileScriptFlowGraph } from './reconcileScriptFlowGraph';

export function buildPersistedPlotGraph(
  value: unknown,
  rowCount: number,
  flowRows?: Array<Record<string, string>>,
): FlowGraph | undefined {
  try {
    const parsed = parseStoryPlotPlan(value);
    const storyNodeIds = parsed.version === 2
      ? parsed.storyNodeOrder
      : parsed.nodes.flatMap((node) => node.storyNodeIds);
    const plan = validateStoryPlotPlan(parsed, storyNodeIds, { allowUnreachable: true });
    const rowIndexByStoryNodeId = new Map(
      storyNodeIds.map((storyNodeId, rowIndex) => [storyNodeId, rowIndex])
    );

    const graph: FlowGraph = {
      nodes: plan.nodes.map((node) => {
        const rowIndexes = node.storyNodeIds.map((storyNodeId) => (
          rowIndexByStoryNodeId.get(storyNodeId)!
        ));
        return {
          id: node.id,
          label: node.title,
          rowIndex: rowIndexes[0],
          rowIndexes,
        };
      }),
      edges: plan.edges.map((edge) => edge.optionText === null ? {
        from: edge.fromPlotNodeId,
        to: edge.toPlotNodeId,
      } : {
        from: edge.fromPlotNodeId,
        to: edge.toPlotNodeId,
        optionText: edge.optionText,
        optionIndex: edge.optionIndex,
      }),
    };
    if (flowRows && flowRows.length === rowCount) {
      const knownIds = new Set(storyNodeIds);
      const matchedIds = new Set<string>();
      let hasDuplicateLabels = false;
      const rows = flowRows.map((row, index) => {
        const label = String(row.Label ?? row['Story jump node'] ?? row.label ?? '').trim();
        if (!knownIds.has(label)) return { id: `inserted:${index}` };
        if (matchedIds.has(label)) hasDuplicateLabels = true;
        matchedIds.add(label);
        return { id: label };
      });
      if (!hasDuplicateLabels && matchedIds.size > 0 && (
        matchedIds.size === storyNodeIds.length || matchedIds.size === rowCount
      )) {
        return coalesceLegacyPlotFragments(reconcileScriptFlowGraph({
          graph,
          previousRows: storyNodeIds.map(id => ({ id })),
          rows,
        }));
      }
    }
    if (storyNodeIds.length !== rowCount) return undefined;
    return coalesceLegacyPlotFragments(graph);
  } catch {
    return undefined;
  }
}

function coalesceLegacyPlotFragments(graph: FlowGraph): FlowGraph {
  const nodes = graph.nodes.map((node) => ({ ...node, rowIndexes: [...node.rowIndexes] }));
  let edges = graph.edges.map((edge) => ({ ...edge }));

  while (true) {
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const candidate = edges.find((edge) => {
      if (edge.optionText !== undefined) return false;
      const from = nodeById.get(edge.from);
      const to = nodeById.get(edge.to);
      if (!from || !to || from.label !== to.label) return false;
      const fromLastRow = Math.max(...from.rowIndexes);
      const toFirstRow = Math.min(...to.rowIndexes);
      if (fromLastRow + 1 !== toFirstRow) return false;
      return edges.filter((item) => item.from === from.id).length === 1
        && edges.filter((item) => item.to === to.id).length === 1;
    });
    if (!candidate) break;

    const from = nodeById.get(candidate.from)!;
    const to = nodeById.get(candidate.to)!;
    from.rowIndexes = [...from.rowIndexes, ...to.rowIndexes].sort((left, right) => left - right);
    from.rowIndex = from.rowIndexes[0] ?? from.rowIndex;
    nodes.splice(nodes.indexOf(to), 1);
    const edgeKeys = new Set<string>();
    edges = edges.flatMap((edge) => {
      const rewritten = {
        ...edge,
        from: edge.from === to.id ? from.id : edge.from,
        to: edge.to === to.id ? from.id : edge.to,
      };
      if (rewritten.from === rewritten.to) return [];
      const key = JSON.stringify(rewritten);
      if (edgeKeys.has(key)) return [];
      edgeKeys.add(key);
      return [rewritten];
    });
  }

  return { nodes, edges };
}
