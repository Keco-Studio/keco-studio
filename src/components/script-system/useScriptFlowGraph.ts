'use client';

import { useMemo, useState } from 'react';
import type { AssetRow } from '@/lib/types/libraryAssets';
import {
  coalesceThinLinearPlotNodes,
  displayScriptFlowGraph,
  retitleFlowGraph,
  type FlowGraph,
} from '@/lib/script-system/buildScriptFlowGraph';
import { reconcileScriptFlowGraph } from '@/lib/script-system/reconcileScriptFlowGraph';

type ScriptFlowGraphInput = {
  libraryId: string;
  rows: readonly Pick<AssetRow, 'id'>[];
  flowRows: Array<Record<string, string>>;
  persistedGraph?: FlowGraph;
  persistedGraphSource?: unknown;
};

export function useScriptFlowGraph({
  libraryId,
  rows,
  flowRows,
  persistedGraph,
  persistedGraphSource = persistedGraph,
}: ScriptFlowGraphInput): FlowGraph {
  const rowIds = useMemo(() => rows.map(row => row.id), [rows]);
  const [state, setState] = useState(() => ({
    libraryId,
    rowIds,
    flowRows,
    persistedGraphSource,
    hasPersistedGraph: Boolean(persistedGraph),
    graph: displayScriptFlowGraph(persistedGraph, flowRows),
  }));
  const libraryChanged = state.libraryId !== libraryId;
  const rowOrderChanged = state.rowIds.length !== rowIds.length
    || state.rowIds.some((id, index) => id !== rowIds[index]);
  const sourceChanged = state.persistedGraphSource !== persistedGraphSource
    || (Boolean(persistedGraph) && !state.hasPersistedGraph);
  const contentChanged = state.flowRows !== flowRows;
  if (!libraryChanged && !rowOrderChanged && !sourceChanged && !contentChanged) {
    return state.graph;
  }

  let graph = state.graph;
  if (libraryChanged || (persistedGraph && sourceChanged)) {
    graph = displayScriptFlowGraph(persistedGraph, flowRows);
  } else if (!state.hasPersistedGraph && contentChanged) {
    graph = displayScriptFlowGraph(undefined, flowRows);
  } else if (rowOrderChanged) {
    graph = retitleFlowGraph(coalesceThinLinearPlotNodes(reconcileScriptFlowGraph({
      graph,
      previousRows: state.rowIds.map(id => ({ id })),
      rows,
    }), flowRows), flowRows);
  } else if (contentChanged) {
    graph = retitleFlowGraph(graph, flowRows);
  }

  setState({
    libraryId,
    rowIds,
    flowRows,
    persistedGraphSource,
    hasPersistedGraph: Boolean(persistedGraph) || (!libraryChanged && state.hasPersistedGraph),
    graph,
  });
  return graph;
}
