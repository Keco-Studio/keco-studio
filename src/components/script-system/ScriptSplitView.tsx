'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AssetRow } from '@/lib/types/libraryAssets';
import type { DocumentStateToken } from '@/lib/documents/documentStateTypes';
import type { ScriptColumns } from '@/components/libraries/components/VisualNovelScriptView';
import type { ScriptDialogueCharacter } from '@/lib/script-system/scriptDialogueBlocks';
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
import { buildScriptConversationItems } from '@/lib/script-system/scriptConversationModel';
import {
  parseScriptWorkspaceView,
  scriptWorkspaceHref,
  type ScriptWorkspaceView,
} from '@/lib/script-system/scriptWorkspaceView';
import { useScriptDialogueEditor } from './useScriptDialogueEditor';
import { useScriptConversationEditor } from './useScriptConversationEditor';
import { useScriptStoryboard } from './useScriptStoryboard';
import { ScriptDialogueView, type ScriptDialogueViewHandle } from './ScriptDialogueView';
import { FlowChartPanel } from './FlowChartPanel';
import { ScriptWorkspaceTabs } from './ScriptWorkspaceTabs';
import { ScriptWorkspaceToolbar } from './ScriptWorkspaceToolbar';
import { ScriptStoryboardView } from './ScriptStoryboardView';
import styles from './ScriptSplitView.module.css';


export type ScriptSplitViewProps = {
  userId: string;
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
  onOpenCharacter?: (character: ScriptDialogueCharacter) => void;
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
  userId,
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
  onOpenCharacter,
}: ScriptSplitViewProps) {
  const router = useRouter();
  const dialogueViewRef = useRef<ScriptDialogueViewHandle>(null);
  const searchParams = useSearchParams();
  const view = parseScriptWorkspaceView(searchParams.get('view'));
  const scriptStoryboard = useScriptStoryboard({
    projectId,
    libraryId,
    libraryName,
    enabled: view === 'board' && Boolean(projectId),
  });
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
  const conversationItems = useMemo(
    () => buildScriptConversationItems(selectedRows, scriptColumns),
    [scriptColumns, selectedRows],
  );
  const conversationEditor = useScriptConversationEditor({
    projectId,
    libraryId,
    items: conversationItems,
    dialogueEditor,
  });

  const changeView = useCallback(async (nextView: ScriptWorkspaceView) => {
    if (!projectId || conversationEditor.busy || nextView === view) return;
    if (await dialogueViewRef.current?.flushDraft() === false) return;
    if (!await conversationEditor.flush()) return;
    router.replace(scriptWorkspaceHref({ projectId, libraryId, view: nextView }));
  }, [conversationEditor, libraryId, projectId, router, view]);

  useEffect(() => {
    broadcastScriptFlowChartState({ libraryId, collapsed: view !== 'flow' });
  }, [libraryId, view]);

  useEffect(() => {
    const onToggle = () => {
      void changeView(view === 'flow' ? 'dialogue' : 'flow');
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

  return (
    <div className={styles.root}>
      <ScriptWorkspaceToolbar libraryName={libraryName} />
      <ScriptWorkspaceTabs
        value={view}
        onChange={(nextView) => void changeView(nextView)}
        disabled={conversationEditor.busy}
      />
      <div data-script-copy-scope className={styles.body}>
        {view === 'dialogue' ? (
          <section className={`${styles.surface} ${styles.dialogueSurface}`} aria-label="Dialogue">
            <ScriptDialogueView
              ref={dialogueViewRef}
              items={conversationItems}
              characters={dialogueEditor.characters}
              editor={conversationEditor}
              branchName={selectedBranchName || undefined}
              onOpenCharacter={onOpenCharacter}
            />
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
            {scriptStoryboard.error ? (
              <div className={styles.storyboardLoading} role="alert">
                <h2>Storyboard unavailable</h2>
                <p>{scriptStoryboard.error}</p>
                <button type="button" onClick={scriptStoryboard.retry}>Retry</button>
              </div>
            ) : scriptStoryboard.storyboard && userId ? (
              <ScriptStoryboardView
                key={`${userId}:${scriptStoryboard.storyboard.id}`}
                storyboard={scriptStoryboard.storyboard}
                userId={userId}
              />
            ) : (
              <div className={styles.storyboardLoading} role="status" aria-live="polite">
                <h2>{scriptStoryboard.storyboard && !userId
                  ? 'Loading current user'
                  : scriptStoryboard.creating ? 'Creating Storyboard' : 'Loading Storyboard'}</h2>
                <p>Preparing the Storyboard workspace…</p>
              </div>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
