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
import { showErrorToast } from '@/lib/utils/toast';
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
import type { FlowGraph } from '@/lib/script-system/buildScriptFlowGraph';
import { useScriptFlowGraph } from './useScriptFlowGraph';
import { buildScriptConversationItems } from '@/lib/script-system/scriptConversationModel';
import {
  loadScriptCharacterProfiles,
  saveScriptCharacterProfile,
  saveScriptCharacterPortrait,
} from '@/lib/script-system/scriptCharacterProfilesService';
import {
  parseScriptWorkspaceView,
  scriptWorkspaceHref,
  type ScriptWorkspaceView,
} from '@/lib/script-system/scriptWorkspaceView';
import { useScriptDialogueEditor } from './useScriptDialogueEditor';
import { useScriptConversationEditor } from './useScriptConversationEditor';
import { useScriptStoryboard } from './useScriptStoryboard';
import { ScriptDialogueView, type ScriptDialogueViewHandle } from './ScriptDialogueView';
import { ScriptFlowView } from './ScriptFlowView';
import { ScriptWorkspaceTabs } from './ScriptWorkspaceTabs';
import { ScriptWorkspaceToolbar } from './ScriptWorkspaceToolbar';
import { ScriptStoryboardPlaceholder, ScriptStoryboardView } from './ScriptStoryboardView';
import type {
  ScriptCharacterLibraryTable,
  ScriptCharacterProfile,
  ScriptCharacterPortraitOptions,
} from './ScriptCharacterPicker';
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

function flowRowsForWorkspace(
  rows: AssetRow[],
  flowRows: Array<Record<string, string>>,
  columns: ScriptColumns,
) {
  const options = columns.options ?? [
    [0, columns.option0Key, columns.option0NextKey, columns.option0CommandsKey],
    [1, columns.option1Key, columns.option1NextKey, columns.option1CommandsKey],
    [2, columns.option2Key, columns.option2NextKey, columns.option2CommandsKey],
  ].flatMap(([index, textKey, nextKey, commandsKey]) => (
    typeof index === 'number' && typeof textKey === 'string' && typeof nextKey === 'string'
      ? [{ index, textKey, nextKey, commandsKey: typeof commandsKey === 'string' ? commandsKey : undefined }]
      : []
  ));
  return rows.map((row, rowIndex) => {
    const value = (key?: string) => key ? row.propertyValues[key] : undefined;
    const optionValues = Object.fromEntries(options.flatMap((option) => [
      [`Option${option.index}`, value(option.textKey)],
      [`Option${option.index}_Next`, value(option.nextKey)],
      [`Option${option.index}_Commands`, value(option.commandsKey)],
    ]));
    return {
      id: row.id,
      values: {
        Label: value(columns.labelKey),
        Type: value(columns.typeKey),
        Name: value(columns.nameKey),
        Content: value(columns.contentKey),
        Commands: value(columns.commandsKey),
        ...optionValues,
        ...(flowRows[rowIndex] ?? {}),
      },
    };
  });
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
  const graph = useScriptFlowGraph({ libraryId, rows, flowRows, persistedGraph });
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
  const [characterProfiles, setCharacterProfiles] = useState<ScriptCharacterProfile[]>([]);
  const [characterLibraryTables, setCharacterLibraryTables] = useState<ScriptCharacterLibraryTable[]>([]);
  const [characterPortraitBusy, setCharacterPortraitBusy] = useState('');
  const [characterPortraitError, setCharacterPortraitError] = useState('');

  const updateCharacterProfile = useCallback((saved: ScriptCharacterProfile) => {
    setCharacterProfiles((current) => [
      ...current.filter((profile) => profile.id !== saved.id && profile.name.trim().toLowerCase() !== saved.name.trim().toLowerCase()),
      saved,
    ]);
  }, []);

  const createCharacter = useCallback(async (profile: ScriptCharacterProfile, options: ScriptCharacterPortraitOptions) => {
    if (!projectId) throw new Error('A project is required to create characters');
    setCharacterPortraitBusy(profile.id);
    setCharacterPortraitError('');
    try {
      let saved = await saveScriptCharacterProfile(projectId, libraryId, profile);
      if (options.file || options.generate) saved = await saveScriptCharacterPortrait(saved.id, options.file);
      updateCharacterProfile(saved);
    } finally {
      setCharacterPortraitBusy('');
    }
  }, [libraryId, projectId, updateCharacterProfile]);

  useEffect(() => {
    if (!projectId || !supabase) return;
    let cancelled = false;
    void loadScriptCharacterProfiles(projectId, libraryId)
      .then((result) => {
        if (cancelled) return;
        setCharacterProfiles(result.profiles);
        setCharacterLibraryTables(result.libraryTables);
      })
      .catch(() => {
        if (cancelled) return;
        setCharacterProfiles([]);
        setCharacterLibraryTables([]);
      });
    return () => { cancelled = true; };
  }, [libraryId, projectId, supabase]);

  const changeCharacterProfile = useCallback(async (profile: ScriptCharacterProfile) => {
    if (!projectId) return;
    try {
      const saved = await saveScriptCharacterProfile(projectId, libraryId, profile);
      setCharacterProfiles((current) => {
        const normalizedName = saved.name.trim().toLowerCase();
        const next = current.filter((item) => (
          item.id !== saved.id && item.name.trim().toLowerCase() !== normalizedName
        ));
        return [...next, saved];
      });
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : 'Failed to add character');
    }
  }, [libraryId, projectId]);

  const importCharacterProfiles = useCallback(async (
    selectedCharacters: ScriptCharacterLibraryTable['characters'],
    sourceLibraryId: string,
  ) => {
    if (!projectId) return;
    try {
      const saved = await Promise.all(selectedCharacters.map((character) => (
        saveScriptCharacterProfile(projectId, libraryId, {
          id: `library:${character.id}`,
          name: character.name,
          appearance: character.appearance ?? '',
          sourceLibraryId,
          sourceAssetId: character.id,
        })
      )));
      setCharacterProfiles((current) => {
        const importedNames = new Set(saved.map((profile) => profile.name.trim().toLowerCase()));
        return [
          ...current.filter((profile) => !importedNames.has(profile.name.trim().toLowerCase())),
          ...saved,
        ];
      });
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : 'Failed to import characters');
    }
  }, [libraryId, projectId]);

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

  const changeCharacterPortrait = useCallback(async (characterId: string, file?: File, draft?: ScriptCharacterProfile) => {
    if (!projectId || characterPortraitBusy) return;
    const profile = draft ?? characterProfiles.find((character) => character.id === characterId)
      ?? { id: characterId, name: characterId, appearance: '' };
    setCharacterPortraitBusy(file ? `reference-upload:${characterId}` : characterId);
    setCharacterPortraitError('');
    try {
      const saved = await saveScriptCharacterProfile(projectId, libraryId, profile);
      updateCharacterProfile(await saveScriptCharacterPortrait(saved.id, file));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save portrait';
      setCharacterPortraitError(message);
      showErrorToast(message);
    } finally {
      setCharacterPortraitBusy('');
    }
  }, [characterPortraitBusy, characterProfiles, libraryId, projectId, updateCharacterProfile]);

  const flowViewRows = useMemo(
    () => flowRowsForWorkspace(rows, flowRows, scriptColumns),
    [flowRows, rows, scriptColumns],
  );

  const flushDialogueDrafts = useCallback(async () => {
    if (await dialogueViewRef.current?.flushDraft() === false) return false;
    return conversationEditor.flush();
  }, [conversationEditor]);

  const changeView = useCallback(async (nextView: ScriptWorkspaceView) => {
    if (!projectId || conversationEditor.busy || nextView === view) return;
    if (!await flushDialogueDrafts()) return;
    router.replace(scriptWorkspaceHref({ projectId, libraryId, view: nextView }));
  }, [conversationEditor.busy, flushDialogueDrafts, libraryId, projectId, router, view]);

  const focusDialogueSource = useCallback((rowId: string) => {
    if (!projectId) return;
    const href = scriptWorkspaceHref({ projectId, libraryId, view: 'dialogue' });
    router.replace(`${href}?view=dialogue&rowId=${encodeURIComponent(rowId)}`);
  }, [libraryId, projectId, router]);

  const requestedDialogueRowId = view === 'dialogue' ? searchParams.get('rowId') : null;
  useEffect(() => {
    if (!requestedDialogueRowId) return;
    dialogueViewRef.current?.focusSourceRow(requestedDialogueRowId);
  }, [conversationItems, requestedDialogueRowId]);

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
              characterProfiles={characterProfiles}
              onChangeCharacterProfile={projectId ? changeCharacterProfile : undefined}
              onCreateCharacter={projectId ? createCharacter : undefined}
              onGenerateCharacterPortrait={projectId ? (characterId, profile) => changeCharacterPortrait(characterId, undefined, profile) : undefined}
              onUploadCharacterPortrait={projectId ? changeCharacterPortrait : undefined}
              characterPortraitBusy={characterPortraitBusy}
              characterPortraitError={characterPortraitError}
              libraryTables={characterLibraryTables}
              onImportCharacters={projectId ? importCharacterProfiles : undefined}
              editor={conversationEditor}
              branchName={selectedBranchName || undefined}
              onOpenCharacter={onOpenCharacter}
            />
          </section>
        ) : null}
        {view === 'flow' ? (
          <section className={`${styles.surface} ${styles.flowSurface}`} aria-label="Flow Chart">
            <ScriptFlowView
              graph={displayedGraph}
              rows={flowViewRows}
              selectedNodeId={selectedPlotNodeId}
              previewNodeIds={graphPreview?.graph.createdNodeIds}
              readOnly={Boolean(graphPreview)}
              onSelectNode={selectPlotNode}
              onFocusDialogue={focusDialogueSource}
              projectId={projectId}
              libraryId={libraryId}
              characters={dialogueEditor.characters.map((character) => character.name)}
              beforeOpen={flushDialogueDrafts}
              onSaved={dialogueEditor.refreshAfterFlow}
            />
          </section>
        ) : null}
        {view === 'board' ? (
          <section
            className={`${styles.surface} ${styles.storyboardSurface}`}
            aria-label="Storyboard"
            aria-busy={!scriptStoryboard.error && (!scriptStoryboard.storyboard || !userId)}
          >
            {scriptStoryboard.error ? (
              <div className={styles.storyboardError} role="alert">
                <h2>Storyboard unavailable</h2>
                <p>{scriptStoryboard.error}</p>
                <button type="button" onClick={scriptStoryboard.retry}>Retry</button>
              </div>
            ) : scriptStoryboard.storyboard && userId ? (
              <ScriptStoryboardView
                key={`${userId}:${scriptStoryboard.storyboard.id}`}
                storyboard={scriptStoryboard.storyboard}
                userId={userId}
                characterProfiles={characterProfiles}
              />
            ) : (
              <ScriptStoryboardPlaceholder name={`${libraryName.trim() || 'Untitled Script'} board`} />
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
