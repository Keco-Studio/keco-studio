'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AssetRow } from '@/lib/types/libraryAssets';
import type { DocumentStateToken } from '@/lib/documents/documentStateTypes';
import type { ScriptColumns } from '@/components/libraries/components/VisualNovelScriptView';
import { VisualNovelScriptView } from '@/components/libraries/components/VisualNovelScriptView';
import {
  SCRIPT_FLOW_CHART_TOGGLE_EVENT,
  broadcastScriptFlowChartState,
} from '@/lib/script-system/flowChartTopBarEvents';
import {
  STORY_GRAPH_PREVIEW_CLEAR_EVENT,
  STORY_GRAPH_PREVIEW_SHOW_EVENT,
  type StoryGraphPreviewClearDetail,
  type StoryGraphPreviewShowDetail,
} from '@/lib/script-system/storyGraphPreviewEvents';
import {
  coalesceThinLinearPlotNodes,
  displayScriptFlowGraph,
  retitleFlowGraph,
  type FlowGraph,
} from '@/lib/script-system/buildScriptFlowGraph';
import { reconcileScriptFlowGraph } from '@/lib/script-system/reconcileScriptFlowGraph';
import {
  parseScriptWorkspaceView,
  scriptWorkspaceHref,
  type ScriptWorkspaceView,
} from '@/lib/script-system/scriptWorkspaceView';
import { useScriptDialogueEditor } from './useScriptDialogueEditor';
import { FlowChartPanel } from './FlowChartPanel';
import { ScriptWorkspaceTabs } from './ScriptWorkspaceTabs';
import { ScriptWorkspaceToolbar } from './ScriptWorkspaceToolbar';
import styles from './ScriptSplitView.module.css';


export type ScriptSplitViewProps = {
  projectId?: string;
  libraryId: string;
  libraryName?: string;
  rows: AssetRow[];
  scriptColumns: ScriptColumns;
  flowRows: Array<Record<string, string>>;
  persistedGraph?: FlowGraph;
  supabase?: SupabaseClient;
  sourceDocumentId?: string | null;
  sourceToken?: DocumentStateToken | null;
};

export function resolveOptionTargetPlotNodeId(
  targetLabel: string,
  rows: AssetRow[],
  labelKey: string | undefined,
  graph: FlowGraph,
): string | undefined {
  if (!labelKey) return undefined;
  const normalizedTarget = targetLabel.trim();
  if (!normalizedTarget) return undefined;
  const targetRowIndex = rows.findIndex((row) => (
    String(row.propertyValues[labelKey] ?? '').trim() === normalizedTarget
  ));
  if (targetRowIndex < 0) return undefined;
  return graph.nodes.find((node) => node.rowIndexes.includes(targetRowIndex))?.id;
}

export function resolveSelectedPlotNodeId(params: {
  libraryId: string;
  selectedLibraryId: string;
  selectedNodeId: string;
  anchorRowId: string | null;
  rows: AssetRow[];
  graph: FlowGraph;
}): string {
  const {
    libraryId,
    selectedLibraryId,
    selectedNodeId,
    anchorRowId,
    rows,
    graph,
  } = params;
  if (
    selectedLibraryId === libraryId
    && graph.nodes.some((node) => node.id === selectedNodeId)
  ) {
    return selectedNodeId;
  }
  if (selectedLibraryId === libraryId && anchorRowId) {
    const anchorIndex = rows.findIndex((row) => row.id === anchorRowId);
    const anchoredNode = graph.nodes.find((node) => node.rowIndexes.includes(anchorIndex));
    if (anchoredNode) return anchoredNode.id;
  }
  return graph.nodes[0]?.id ?? '';
}

function sameRowIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length
    && left.every((rowId, index) => rowId === right[index]);
}

export function ScriptSplitView({
  libraryId,
  libraryName = 'Untitled Script',
  projectId,
  rows,
  scriptColumns,
  flowRows,
  persistedGraph,
  supabase,
  sourceDocumentId,
  sourceToken,
}: ScriptSplitViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const view = parseScriptWorkspaceView(searchParams.get('view'));
  const initialGraph = useMemo(
    () => displayScriptFlowGraph(persistedGraph, flowRows),
    [flowRows, persistedGraph]
  );
  const rowIds = useMemo(() => rows.map((row) => row.id), [rows]);
  const [graphState, setGraphState] = useState(() => ({
    libraryId,
    graph: initialGraph,
    rowIds,
  }));
  let graph = graphState.graph;
  if (graphState.libraryId !== libraryId) {
    graph = initialGraph;
    setGraphState({ libraryId, graph, rowIds });
  } else if (!sameRowIds(graphState.rowIds, rowIds)) {
    graph = retitleFlowGraph(coalesceThinLinearPlotNodes(reconcileScriptFlowGraph({
      graph: graphState.graph,
      previousRows: graphState.rowIds.map((id) => ({ id })),
      rows,
    }), flowRows), flowRows);
    setGraphState({ libraryId, graph, rowIds });
  }
  const [graphPreview, setGraphPreview] = useState<StoryGraphPreviewShowDetail | null>(null);
  const [plotSelection, setPlotSelection] = useState(() => ({
    libraryId,
    nodeId: graph.nodes[0]?.id ?? '',
    anchorRowId: graph.nodes[0]?.rowIndexes
      .map((index) => rows[index]?.id)
      .find(Boolean) ?? null,
  }));
  const selectedPlotNodeId = resolveSelectedPlotNodeId({
    libraryId,
    selectedLibraryId: plotSelection.libraryId,
    selectedNodeId: plotSelection.nodeId,
    anchorRowId: plotSelection.anchorRowId,
    rows,
    graph,
  });
  const displayedGraph = graphPreview?.graph ?? graph;

  const selectedRows = useMemo(() => {
    const selected = graph.nodes.find((node) => node.id === selectedPlotNodeId);
    return selected?.rowIndexes
      .map((index) => rows[index])
      .filter((row): row is AssetRow => Boolean(row)) ?? [];
  }, [graph.nodes, rows, selectedPlotNodeId]);

  const selectedBranchName = useMemo(() => {
    const selected = graph.nodes.find((node) => node.id === selectedPlotNodeId);
    return selected?.label?.trim() || '';
  }, [graph.nodes, selectedPlotNodeId]);

  const dialogueFields = useMemo(() => {
    if (!scriptColumns.typeKey || !scriptColumns.nameKey || !scriptColumns.contentKey) {
      return null;
    }
    return {
      typeKey: scriptColumns.typeKey,
      nameKey: scriptColumns.nameKey,
      contentKey: scriptColumns.contentKey,
    };
  }, [scriptColumns.contentKey, scriptColumns.nameKey, scriptColumns.typeKey]);

  const dialogueEditor = useScriptDialogueEditor({
    supabase: supabase ?? null,
    libraryId,
    rows,
    selectedRows,
    fields: dialogueFields,
    projectId,
    sourceDocumentId,
    sourceToken,
  });

  const editingProps = dialogueEditor.enabled
    ? {
        characters: dialogueEditor.characters,
        blocks: dialogueEditor.blocks,
        editingBlockId: dialogueEditor.editingBlockId,
        setEditingBlockId: dialogueEditor.setEditingBlockId,
        finishEditingBlock: dialogueEditor.finishEditingBlock,
        isBusy: dialogueEditor.isBusy,
        canUndo: dialogueEditor.canUndo,
        canRedo: dialogueEditor.canRedo,
        onUndo: () => dialogueEditor.undo(),
        onRedo: () => dialogueEditor.redo(),
        onInsertAfterBlock: (blockId: string, speaker: string) => (
          dialogueEditor.insertAfterBlock(blockId, speaker)
        ),
        onChangeBlockSpeaker: (blockId: string, speaker: string) => (
          dialogueEditor.changeBlockSpeaker(blockId, speaker)
        ),
        onChangeSpeakerSide: (speaker: string, side: 'left' | 'right') => (
          dialogueEditor.changeSpeakerSide(speaker, side)
        ),
        onSaveBlock: (
          blockId: string,
          values: { action: string; dialogue: string },
        ) => dialogueEditor.saveBlock(blockId, values),
        onDeleteBlock: (blockId: string) => dialogueEditor.deleteBlock(blockId),
        onReorderBlock: (fromIndex: number, toIndex: number) => (
          dialogueEditor.reorderBlock(fromIndex, toIndex)
        ),
      }
    : undefined;

  const changeView = useCallback((nextView: ScriptWorkspaceView) => {
    if (!projectId || dialogueEditor.isBusy || nextView === view) return;
    router.replace(scriptWorkspaceHref({ projectId, libraryId, view: nextView }));
  }, [dialogueEditor.isBusy, libraryId, projectId, router, view]);

  useEffect(() => {
    broadcastScriptFlowChartState({ libraryId, collapsed: view !== 'flow' });
  }, [libraryId, view]);

  useEffect(() => {
    const onToggle = () => {
      changeView(view === 'flow' ? 'dialogue' : 'flow');
    };
    window.addEventListener(SCRIPT_FLOW_CHART_TOGGLE_EVENT, onToggle);
    return () => {
      window.removeEventListener(SCRIPT_FLOW_CHART_TOGGLE_EVENT, onToggle);
    };
  }, [changeView, view]);

  useEffect(() => {
    const onShow = (event: Event) => {
      const detail = (event as CustomEvent<StoryGraphPreviewShowDetail>).detail;
      if (detail?.libraryId === libraryId) setGraphPreview(detail);
    };
    const onClear = (event: Event) => {
      const detail = (event as CustomEvent<StoryGraphPreviewClearDetail>).detail;
      setGraphPreview((current) => (
        current?.actionId === detail?.actionId ? null : current
      ));
    };
    window.addEventListener(STORY_GRAPH_PREVIEW_SHOW_EVENT, onShow);
    window.addEventListener(STORY_GRAPH_PREVIEW_CLEAR_EVENT, onClear);
    return () => {
      window.removeEventListener(STORY_GRAPH_PREVIEW_SHOW_EVENT, onShow);
      window.removeEventListener(STORY_GRAPH_PREVIEW_CLEAR_EVENT, onClear);
    };
  }, [libraryId]);

  const selectPlotNode = useCallback((nodeId: string) => {
    const node = graph.nodes.find((item) => item.id === nodeId);
    if (!node) return;
    setPlotSelection({
      libraryId,
      nodeId,
      anchorRowId: node.rowIndexes.map((index) => rows[index]?.id).find(Boolean) ?? null,
    });
  }, [graph.nodes, libraryId, rows]);

  const selectOptionTarget = useCallback((targetLabel: string) => {
    const nodeId = resolveOptionTargetPlotNodeId(
      targetLabel,
      rows,
      scriptColumns.labelKey,
      graph,
    );
    if (nodeId) selectPlotNode(nodeId);
  }, [graph, rows, scriptColumns.labelKey, selectPlotNode]);

  return (
    <div className={styles.root}>
      <ScriptWorkspaceToolbar libraryName={libraryName} />
      <ScriptWorkspaceTabs
        value={view}
        onChange={changeView}
        disabled={dialogueEditor.isBusy}
      />
      <div data-script-copy-scope className={styles.body}>
        {view === 'dialogue' ? (
          <section className={`${styles.surface} ${styles.dialogueSurface}`} aria-label="Dialogue">
            <div className={styles.leftBody} tabIndex={0} onKeyDown={e=>{
              if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z' && !e.altKey && !(e.target as Element).closest('textarea,input,[contenteditable=true]')) {
                e.preventDefault(); if(e.shiftKey)void dialogueEditor.redo();else void dialogueEditor.undo();
              }
            }}>
                <VisualNovelScriptView
                  rows={selectedRows}
                  scriptColumns={scriptColumns}
                  mode="plot-node"
                  branchName={selectedBranchName || undefined}
                  branchKey={plotSelection.anchorRowId ?? selectedPlotNodeId}
                  onSelectOptionTarget={selectOptionTarget}
                  editing={editingProps}
                />
            </div>
          </section>
        ) : null}
        {view === 'flow' ? (
          <section className={`${styles.surface} ${styles.flowSurface}`} aria-label="Flow Chart">
            <FlowChartPanel
              graph={displayedGraph}
              title="Branch Structure"
              selectedPlotNodeId={selectedPlotNodeId}
              previewNodeIds={graphPreview?.graph.createdNodeIds}
              onSelectPlotNode={selectPlotNode}
            />
          </section>
        ) : null}
        {view === 'board' ? (
          <section className={`${styles.surface} ${styles.storyboardSurface}`} aria-label="Storyboard">
            <div className={styles.storyboardLoading} role="status" aria-live="polite">
              <h2>Loading Storyboard</h2>
              <p>Preparing the Storyboard workspace…</p>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
