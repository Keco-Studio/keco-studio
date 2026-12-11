'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { readLevelDesignProjectPreference, writeLevelDesignProjectPreference } from '@/lib/level-design/projectPreference';
import { DraftSidebar } from './components/DraftSidebar';
import { PageStrip } from './components/PageStrip';
import { LevelDesignCanvas, type LevelDesignTool } from './components/LevelDesignCanvas';
import { LevelDesignInspector } from './components/LevelDesignInspector';
import { LevelDesignToolbar } from './components/LevelDesignToolbar';
import { LevelDesignToolRail } from './components/LevelDesignToolRail';
import { RecoveryDialog } from './components/RecoveryDialog';
import { useLevelDesignAutosave } from './hooks/useLevelDesignAutosave';
import { useLevelDesignData } from './hooks/useLevelDesignData';
import { useLevelDesignExport } from './hooks/useLevelDesignExport';
import { createEditorHistory, type EditorHistory } from './model/editorHistory';
import type { LevelDesignCommand } from './model/editorReducer';
import { clearLevelDesignRecovery, readLevelDesignRecovery, type LevelDesignRecovery } from './model/recovery';
import { createEmptyLevelDesignScene } from './model/scene';
import type { LevelDesignDraft, LevelDesignPage } from './services/levelDesignService';
import styles from './LevelDesignWorkspace.module.css';

export function LevelDesignWorkspace() {
  const preferred = useMemo(() => readLevelDesignProjectPreference(), []);
  const [projectId, setProjectId] = useState(preferred?.projectId ?? '');
  const [draftId, setDraftId] = useState('');
  const [pageId, setPageId] = useState('');
  const [history, setHistory] = useState<EditorHistory | null>(null);
  const [selectionIds, setSelectionIds] = useState<string[]>([]);
  const [tool, setTool] = useState<LevelDesignTool>('select');
  const [recovery, setRecovery] = useState<LevelDesignRecovery | null>(null);
  const data = useLevelDesignData(projectId, draftId);
  const projects = data.projects.data ?? [];
  const drafts = data.drafts.data ?? [];
  const pages = data.detail.data?.pages ?? [];
  const activePage = pages.find((page) => page.id === pageId) ?? pages[0];
  const emptyScene = useMemo(() => createEmptyLevelDesignScene(), []);
  const recoveryKey = `keco.level-design.recovery:${data.userId || 'anonymous'}:${projectId}:${draftId}:${activePage?.id ?? 'none'}`;
  const savePage = useCallback((input: Parameters<typeof data.service.savePage>[0]) => data.service.savePage(input), [data.service]);
  const autosave = useLevelDesignAutosave({
    pageId: activePage?.id ?? '',
    revision: activePage?.revision ?? 1,
    initialScene: activePage?.scene ?? emptyScene,
    recoveryKey,
    enabled: Boolean(activePage && history && !data.readOnly),
    savePage,
  });
  const exportPages = pages.map((page) => ({ name: page.name, scene: page.id === activePage?.id && history ? history.scene : page.scene }));
  const exporter = useLevelDesignExport({
    draftName: data.detail.data?.draft.name ?? 'level-design',
    currentPage: activePage && history ? { name: activePage.name, scene: history.scene } : null,
    pages: exportPages,
    flush: autosave.flush,
  });

  useEffect(() => {
    if (!data.projects.data || projects.some((project) => project.id === projectId)) return;
    const fallback = projects[0];
    setProjectId(fallback?.id ?? '');
    setDraftId('');
    setPageId('');
    if (fallback) {
      writeLevelDesignProjectPreference({ projectId: fallback.id, projectName: fallback.name });
    }
  }, [data.projects.data, projectId, projects]);
  useEffect(() => { if (projectId && !drafts.some((draft) => draft.id === draftId)) setDraftId(drafts[0]?.id ?? ''); }, [projectId, draftId, drafts]);
  useEffect(() => { if (activePage) { setPageId(activePage.id); setHistory(createEditorHistory(activePage.scene)); setSelectionIds([]); } else { setPageId(''); setHistory(null); } }, [activePage?.id]);
  useEffect(() => {
    setRecovery(activePage ? readLevelDesignRecovery(recoveryKey) : null);
  }, [activePage?.id, recoveryKey]);

  const selectProject = async (id: string) => {
    if (!(await autosave.flush())) return;
    const project = projects.find((item) => item.id === id);
    setProjectId(id); setDraftId(''); setPageId('');
    if (project) writeLevelDesignProjectPreference({ projectId: id, projectName: project.name });
  };
  const command = (value: LevelDesignCommand) => {
    if (!history || data.readOnly) return;
    const next = history.execute(value);
    if (next !== history) { setHistory(next); autosave.update(next.scene); }
  };
  const saveStatus = ({ saved: 'Saved', dirty: 'Unsaved', saving: 'Saving…', failed: 'Save failed', conflict: 'Conflict' } as const)[autosave.status];
  const renameDraft = async (draft: LevelDesignDraft) => { const name = window.prompt('Draft name', draft.name)?.trim(); if (name) await data.renameDraft.mutateAsync({ id: draft.id, name }); };
  const deleteDraft = async (draft: LevelDesignDraft) => { if (window.confirm(`Delete “${draft.name}”?`)) { await data.deleteDraft.mutateAsync(draft.id); setDraftId(''); } };
  const renamePage = async (page: LevelDesignPage) => { const name = window.prompt('Page name', page.name)?.trim(); if (name) await data.renamePage.mutateAsync({ id: page.id, name }); };
  const deletePage = async (id: string) => { if (window.confirm('Delete this page?')) { await data.deletePage.mutateAsync(id); setPageId(''); } };

  return <main className={styles.workspace} data-testid="level-design-workspace">
    <DraftSidebar projects={projects} projectId={projectId} drafts={drafts} activeDraftId={draftId} readOnly={data.readOnly} onProjectChange={(id) => void selectProject(id)} onSelectDraft={async (id) => { if (await autosave.flush()) setDraftId(id); }} onCreateDraft={async (name) => { if (!(await autosave.flush())) return; const result = await data.createDraft.mutateAsync({ name }); setDraftId(result.draft.id); setPageId(result.page.id); }} onRenameDraft={renameDraft} onDeleteDraft={deleteDraft} />
    <section className={styles.editor} aria-label="Level design editor">
      {!draftId ? null : history && activePage ? <div className={styles.editorShell}>
        <PageStrip pages={pages} activePageId={activePage.id} readOnly={data.readOnly} onSelectPage={async (id) => { if (await autosave.flush()) setPageId(id); }} onCreatePage={async () => { if (!(await autosave.flush())) return; const page = await data.createPage.mutateAsync({}); setPageId(page.id); }} onDuplicatePage={async (id) => { if (!(await autosave.flush())) return; const page = await data.duplicatePage.mutateAsync(id); setPageId(page.id); }} onRenamePage={renamePage} onDeletePage={deletePage} onReorderPages={(ids) => data.reorderPages.mutate(ids)} />
        <LevelDesignToolbar tool={tool} readOnly={data.readOnly} canUndo={history.canUndo} canRedo={history.canRedo} gridVisible={history.scene.grid.visible} saveStatus={saveStatus} onToolChange={setTool} onUndo={() => { const next = history.undo(); setHistory(next); autosave.update(next.scene); }} onRedo={() => { const next = history.redo(); setHistory(next); autosave.update(next.scene); }} onGridChange={(visible) => command({ type: 'set-grid-visible', visible })} onSave={() => void autosave.flush()} exportStatus={exporter.status} onExportCurrent={() => void exporter.exportCurrent()} onExportAll={() => void exporter.exportAll()} />
        {recovery ? <RecoveryDialog mode="recovery" onRestore={() => { const next = createEditorHistory(recovery.scene); setHistory(next); autosave.update(next.scene); setRecovery(null); }} onDiscard={() => { clearLevelDesignRecovery(recoveryKey); setRecovery(null); }} /> : autosave.conflict ? <RecoveryDialog mode="conflict" onRestore={() => void (async () => { const page = await data.createPage.mutateAsync({ name: `${activePage.name} (recovered)` }); await data.service.savePage({ pageId: page.id, expectedRevision: page.revision, scene: history.scene }); autosave.discard(); setPageId(page.id); })()} onDiscard={() => void (async () => { autosave.discard(); const refreshed = await data.detail.refetch(); const serverPage = refreshed.data?.pages.find((page) => page.id === activePage.id); if (serverPage) setHistory(createEditorHistory(serverPage.scene)); })()} /> : null}
        <div className={`${styles.workArea} ${styles.workAreaWithInspector}`}><LevelDesignToolRail scene={history.scene} tool={tool} readOnly={data.readOnly} onToolChange={setTool} onCommand={command} /><div className={styles.canvasWrap}><LevelDesignCanvas scene={history.scene} activeTool={tool} selectionIds={selectionIds} readOnly={data.readOnly} onCommand={command} onSelectionChange={setSelectionIds} onToolChange={setTool} /></div><LevelDesignInspector scene={history.scene} selectionIds={selectionIds} readOnly={data.readOnly} onCommand={command} /></div>
      </div> : <div className={styles.emptyCard}><h2>Loading draft…</h2></div>}
    </section>
  </main>;
}
