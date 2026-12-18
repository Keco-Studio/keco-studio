'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AssetRow } from '@/lib/types/libraryAssets';
import type { DocumentStateToken } from '@/lib/documents/documentStateTypes';
import type { ScriptColumns } from '@/components/libraries/components/VisualNovelScriptView';
import { VisualNovelScriptView } from '@/components/libraries/components/VisualNovelScriptView';
import {
  clampSplitRatio,
  readSplitRatio,
  writeSplitRatio,
} from '@/lib/script-system/splitRatioStorage';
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
import { useScriptDialogueEditor } from './useScriptDialogueEditor';
import { FlowChartPanel } from './FlowChartPanel';
import { InlineFlowChart } from './InlineFlowChart';
import { projectFlowGraph } from '@/lib/script-system/flow-editing/projection';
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

const MIN_PANE_PX = 240;
const DIVIDER_WIDTH = 6;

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
  let sceneGraph = graphState.graph;
  if (graphState.libraryId !== libraryId) {
    sceneGraph = initialGraph;
    setGraphState({ libraryId, graph: sceneGraph, rowIds });
  } else if (!sameRowIds(graphState.rowIds, rowIds)) {
    sceneGraph = retitleFlowGraph(coalesceThinLinearPlotNodes(reconcileScriptFlowGraph({
      graph: graphState.graph,
      previousRows: graphState.rowIds.map((id) => ({ id })),
      rows,
    }), flowRows), flowRows);
    setGraphState({ libraryId, graph: sceneGraph, rowIds });
  }
  // Scene groups describe presentation; current row values determine every edge.
  const graph = useMemo(() => projectFlowGraph(sceneGraph, rows.map((row, index) => ({ id: row.id, values: flowRows[index] ?? {} }))), [sceneGraph, rows, flowRows]);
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
  const [ratio, setRatio] = useState(() => readSplitRatio());
  const [collapsed, setCollapsed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const ratioRef = useRef(ratio);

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

  const [flowSaveRequest, setFlowSaveRequest] = useState(0);
  const pendingFlowFlush = useRef<((saved: boolean) => void) | null>(null);
  useEffect(() => () => { pendingFlowFlush.current?.(false); pendingFlowFlush.current = null; }, [libraryId]);
  const beforeFlowOpen = async () => {
    await dialogueEditor.waitForIdle();
    if (!dialogueEditor.editingBlockId) return true;
    return new Promise<boolean>(resolve => {
      pendingFlowFlush.current = resolve;
      setFlowSaveRequest(v => v + 1);
    });
  };
  const editingProps = dialogueEditor.enabled
    ? {
        characters: dialogueEditor.characters,
        blocks: dialogueEditor.blocks,
        editingBlockId: dialogueEditor.editingBlockId,
        setEditingBlockId: dialogueEditor.setEditingBlockId,
        finishEditingBlock: dialogueEditor.finishEditingBlock,
        isBusy: dialogueEditor.isBusy,
        saveRequestVersion: flowSaveRequest,
        onSaveRequestComplete: (saved: boolean) => { pendingFlowFlush.current?.(saved); pendingFlowFlush.current = null; },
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

  useEffect(() => {
    ratioRef.current = ratio;
  }, [ratio]);

  useEffect(() => {
    broadcastScriptFlowChartState({ libraryId, collapsed });
  }, [libraryId, collapsed]);

  useEffect(() => {
    const onToggle = () => {
      setCollapsed((prev) => !prev);
    };
    window.addEventListener(SCRIPT_FLOW_CHART_TOGGLE_EVENT, onToggle);
    return () => {
      window.removeEventListener(SCRIPT_FLOW_CHART_TOGGLE_EVENT, onToggle);
    };
  }, []);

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

  useEffect(() => {
    if (!dragging) return;

    const onMouseMove = (event: MouseEvent) => {
      const body = bodyRef.current;
      if (!body) return;
      const rect = body.getBoundingClientRect();
      const usable = rect.width - DIVIDER_WIDTH;
      if (usable <= 0) return;

      const minRatio = Math.max(MIN_PANE_PX / usable, 0.35);
      const maxRatio = Math.min(1 - MIN_PANE_PX / usable, 0.8);
      const next = (event.clientX - rect.left) / usable;
      const clamped = clampSplitRatio(
        Math.min(maxRatio, Math.max(minRatio, next))
      );
      ratioRef.current = clamped;
      setRatio(clamped);
    };

    const onMouseUp = () => {
      setDragging(false);
      writeSplitRatio(ratioRef.current);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [dragging]);

  const startDrag = useCallback((event: ReactMouseEvent) => {
    event.preventDefault();
    setDragging(true);
  }, []);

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
      <div
        ref={bodyRef} data-script-copy-scope
        className={`${styles.body} ${dragging ? styles.dragging : ''}`}
      >
          <div
            className={styles.leftPane}
            style={
              collapsed
                ? { flex: '1 1 auto' }
                : { flex: `${ratio} 1 0%` }
            }
          >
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
          </div>

          {!collapsed ? (
            <>
              <div
                className={styles.divider}
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize script panes"
                onMouseDown={startDrag}
              />
              <div
                className={styles.rightPane}
                style={{ flex: `${1 - ratio} 1 0%` }}
              >
                {projectId && supabase && !graphPreview ? <InlineFlowChart
                  key={`${projectId}:${libraryId}`}
                  projectId={projectId} libraryId={libraryId} rowIds={rowIds} sourceVersion={JSON.stringify(flowRows)}
                  characters={dialogueEditor.characters.map(c=>c.name)}
                  onInsertDialogue={dialogueEditor.enabled ? speaker=>dialogueEditor.insertAfterBlock(null,speaker) : undefined}
                  beforeOpen={beforeFlowOpen} onSaved={dialogueEditor.refreshAfterFlow}
                  graph={displayedGraph} title="Branch Structure" selectedPlotNodeId={selectedPlotNodeId}
                  onSelectPlotNode={selectPlotNode} onClose={() => setCollapsed(true)}
                /> : <FlowChartPanel
                  graph={displayedGraph}
                  title="Branch Structure"
                  selectedPlotNodeId={selectedPlotNodeId}
                  previewNodeIds={graphPreview?.graph.createdNodeIds}
                  onSelectPlotNode={selectPlotNode}
                  onClose={() => setCollapsed(true)}
                />}
              </div>
            </>
          ) : null}
      </div>
    </div>
  );
}
