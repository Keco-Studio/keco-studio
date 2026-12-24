'use client';

import { useMemo } from 'react';
import type { FlowGraph } from '@/lib/script-system/buildScriptFlowGraph';
import {
  analyzeFlow,
  commandTokens,
  flowText,
  optionIndexes,
  type FlowRow,
} from '@/lib/script-system/flow-editing/model';
import {
  FlowChartPanel,
  type FlowNodePresentation,
} from './FlowChartPanel';
import { InlineFlowChart } from './InlineFlowChart';
import styles from './ScriptFlowView.module.css';

export type ScriptFlowViewProps = {
  graph: FlowGraph;
  rows: FlowRow[];
  selectedNodeId: string;
  onSelectNode: (nodeId: string) => void;
  onFocusDialogue?: (rowId: string) => void | Promise<void>;
  projectId?: string;
  libraryId: string;
  previewNodeIds?: string[];
  readOnly?: boolean;
  sourceVersion?: string;
  characters?: string[];
  duplicateUrl?: (id: string) => string;
  beforeOpen: () => Promise<boolean>;
  onSaved: () => void | Promise<void>;
};

function sourceRowForNode(rows: FlowRow[]): FlowRow | undefined {
  return rows.find((row) => {
    const type = flowText(row.values.Type).trim();
    if (type === '4') return Boolean(flowText(row.values.Label).trim());
    return Boolean(type || flowText(row.values.Content).trim() || flowText(row.values.Name).trim());
  }) ?? rows[0];
}

export function projectFlowNodePresentations(
  graph: FlowGraph,
  rows: readonly FlowRow[],
): Record<string, FlowNodePresentation> {
  const outgoing = new Map<string, FlowGraph['edges']>();
  const incoming = new Map<string, FlowGraph['edges']>();
  graph.edges.forEach((edge) => {
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge]);
    incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), edge]);
  });
  const diagnostics = analyzeFlow(rows).diagnostics;

  return Object.fromEntries(graph.nodes.map((node, nodeIndex) => {
    const nodeRows = node.rowIndexes
      .map((rowIndex) => rows[rowIndex])
      .filter((row): row is FlowRow => Boolean(row));
    const source = sourceRowForNode(nodeRows);
    const choice = nodeRows.find((row) => optionIndexes(row).some((index) => (
      flowText(row.values[`Option${index}`]).trim()
    )));
    const hasEndCommand = nodeRows.some((row) => commandTokens(row.values.Commands)
      .some((token) => /^End$/i.test(token)));
    const hasScene = nodeRows.some((row) => flowText(row.values.Type).trim() === '4');
    const hasOptionIncoming = (incoming.get(node.id) ?? []).some((edge) => Boolean(edge.optionText));
    const isEntry = nodeIndex === 0;
    const kind: FlowNodePresentation['kind'] = choice
      ? 'choice'
      : hasEndCommand
        ? 'end'
        : hasScene
          ? 'scene'
          : hasOptionIncoming
            ? 'result'
            : isEntry
              ? 'start'
              : !(outgoing.get(node.id)?.length)
                ? 'end'
                : 'story';
    const summary = choice
      ? optionIndexes(choice)
        .map((index) => flowText(choice.values[`Option${index}`]).trim())
        .filter(Boolean)
        .join(' · ')
      : nodeRows.map((row) => flowText(row.values.Content).trim()).find(Boolean) ?? node.label;
    const warning = diagnostics.some((diagnostic) => (
      nodeRows.some((row) => row.id === diagnostic.rowId)
      && diagnostic.code === 'MISSING_TARGET'
    )) ? 'missing-target' as const : undefined;

    const kindLabel = kind === 'start' ? 'Start' : kind === 'end'
      ? 'End'
      : `${kind[0].toUpperCase()}${kind.slice(1)}`;

    return [node.id, {
      kind,
      eyebrow: isEntry && kind !== 'start' ? `Start · ${kindLabel}` : kindLabel,
      summary,
      sourceRowId: source?.id,
      ...(warning ? { warning } : {}),
    }];
  }));
}

export function ScriptFlowView({
  graph,
  rows,
  selectedNodeId,
  onSelectNode,
  onFocusDialogue,
  projectId,
  libraryId,
  previewNodeIds = [],
  readOnly = false,
  sourceVersion,
  characters,
  duplicateUrl,
  beforeOpen,
  onSaved,
}: ScriptFlowViewProps) {
  const nodePresentations = useMemo(
    () => projectFlowNodePresentations(graph, rows),
    [graph, rows],
  );
  const chart = {
    graph,
    title: 'Branch Structure',
    selectedPlotNodeId: selectedNodeId,
    previewNodeIds,
    nodePresentations,
    onSelectPlotNode: onSelectNode,
  };
  const preview = readOnly || previewNodeIds.length > 0;

  return (
    <div className={styles.root} data-flow-workspace="true">
      {projectId && !preview ? (
        <InlineFlowChart
          {...chart}
          projectId={projectId}
          libraryId={libraryId}
          rowIds={rows.map((row) => row.id)}
          sourceVersion={sourceVersion}
          characters={characters}
          duplicateUrl={duplicateUrl}
          beforeOpen={beforeOpen}
          onSaved={onSaved}
          onFocusDialogue={onFocusDialogue}
        />
      ) : (
        <FlowChartPanel
          {...chart}
          readOnly
          previewNodeIds={previewNodeIds}
          referenceLabel={readOnly ? 'Agent preview' : undefined}
        />
      )}
    </div>
  );
}
