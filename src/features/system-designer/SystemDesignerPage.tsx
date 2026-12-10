'use client';

import { useState } from 'react';
import { createDemoState } from './demoData';
import {
  createSystem,
  createTemplate,
  deleteSystem,
  finalizeSystem,
  selectInboundReferences,
  updateSystem,
  type SystemCategory,
  type SystemDesignerState,
  type SystemDraft,
  type SystemTemplate,
} from './model';
import { readSystemDesignerState, writeSystemDesignerState } from './storage';
import { SystemLibrary, type LibraryScope } from './SystemLibrary';
import { SystemWizard, type WizardMode } from './SystemWizard';
import { SystemDetail } from './SystemDetail';
import { DeleteSystemDialog, SaveTemplateDialog, ShareSystemDialog } from './SystemDialogs';
import { TemplateImportDialog } from './TemplateImportDialog';
import styles from './SystemDesigner.module.css';

type WizardState = { mode: WizardMode; draft?: SystemDraft; sourceTemplateId?: string } | null;

function localId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function draftFromTemplate(template: SystemTemplate, state: SystemDesignerState): SystemDraft {
  return {
    name: `${template.sourceSystemName} Copy`,
    category: template.category,
    applicableScope: template.applicableScope,
    description: template.systemDescription,
    rules: { ...template.rules },
    baseSystemId: null,
    dependencies: template.dependencyBlueprints.flatMap((blueprint) => {
      const target = state.systems.find((system) => system.name.toLowerCase() === blueprint.targetName.toLowerCase());
      return target ? [{ systemId: target.id, purpose: blueprint.purpose }] : [];
    }),
  };
}

export function SystemDesignerPage() {
  const [state, setState] = useState<SystemDesignerState>(() => {
    if (typeof window === 'undefined') return createDemoState();
    return readSystemDesignerState(window.localStorage).state;
  });
  const [scope, setScope] = useState<LibraryScope>('current');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<SystemCategory | 'All'>('All');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [wizard, setWizard] = useState<WizardState>(null);
  const [templateImportOpen, setTemplateImportOpen] = useState(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const selectedSystem = state.systems.find((system) => system.id === state.selectedSystemId) ?? state.systems[0] ?? null;
  const selectedTemplate = state.templates.find((template) => template.id === selectedTemplateId) ?? null;
  const inbound = selectedSystem ? selectInboundReferences(state, selectedSystem.id) : [];

  const persist = (next: SystemDesignerState, successMessage?: string) => {
    setState(next);
    if (typeof window !== 'undefined') {
      const result = writeSystemDesignerState(window.localStorage, next);
      if ('message' in result) {
        setFeedback(result.message);
      } else {
        setFeedback(successMessage ?? null);
      }
    }
  };

  const leaveDirty = (action: () => void) => {
    if (dirty && !window.confirm('Discard unsaved System Designer changes?')) return;
    setDirty(false);
    action();
  };

  const changeScope = (nextScope: LibraryScope) => leaveDirty(() => {
    setScope(nextScope);
    setQuery('');
    setCategory('All');
    if (nextScope === 'current') {
      setSelectedTemplateId(null);
    } else {
      const first = state.templates.find((template) => template.source === nextScope);
      setSelectedTemplateId(first?.id ?? null);
    }
  });

  const selectSystem = (id: string) => leaveDirty(() => {
    setScope('current');
    setSelectedTemplateId(null);
    persist({ ...state, selectedSystemId: id });
  });

  const selectTemplate = (id: string) => leaveDirty(() => setSelectedTemplateId(id));

  const createFromWizard = (draft: SystemDraft) => {
    const id = localId('system');
    const now = new Date().toISOString();
    try {
      let next = createSystem(state, draft, { id, now });
      if (wizard?.sourceTemplateId) {
        next = {
          ...next,
          systems: next.systems.map((system) => system.id === id ? { ...system, sourceTemplateId: wizard.sourceTemplateId ?? null } : system),
        };
      }
      persist(next, 'System created as a draft.');
      setScope('current');
      setSelectedTemplateId(null);
      setWizard(null);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'System could not be created.');
    }
  };

  const openTemplateWizard = (template: SystemTemplate) => {
    setTemplateImportOpen(false);
    setWizard({ mode: 'template', draft: draftFromTemplate(template, state), sourceTemplateId: template.id });
  };

  const templatePreview = selectedTemplate ? (
    <main className={styles.detail} aria-label="Template details">
      <header className={styles.detailHeader}>
        <div className={styles.detailIdentity}><span className={styles.kicker}>{selectedTemplate.source === 'mine' ? 'My template' : 'Shared with me'}</span><div className={styles.titleLine}><h2>{selectedTemplate.name}</h2><span className={styles.templateBadge}>Read-only template</span></div><p>{selectedTemplate.category} · Source: {selectedTemplate.sourceSystemName}</p></div>
        <div className={styles.detailActions}><button type="button" className={styles.primaryButton} onClick={() => openTemplateWizard(selectedTemplate)}>Import into project</button></div>
      </header>
      <div className={styles.templateStandalone}><span className={styles.kicker}>Template intent</span><h3>{selectedTemplate.systemDescription}</h3><p>{selectedTemplate.description}</p><div className={styles.projectGrid}><article><span>Applicable scope</span><p>{selectedTemplate.applicableScope}</p></article><article><span>Rule structure</span><h4>{Object.values(selectedTemplate.rules).filter(Boolean).length} sections</h4></article><article><span>Dependency blueprint</span><h4>{selectedTemplate.dependencyBlueprints.length}</h4>{selectedTemplate.dependencyBlueprints.map((item) => <p key={item.targetName}>{item.targetName} · {item.purpose}</p>)}</article></div></div>
    </main>
  ) : null;

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <SystemLibrary
          state={state}
          scope={scope}
          query={query}
          category={category}
          selectedId={scope === 'current' ? selectedSystem?.id ?? null : selectedTemplateId}
          onScopeChange={changeScope}
          onQueryChange={setQuery}
          onCategoryChange={setCategory}
          onSelectSystem={selectSystem}
          onSelectTemplate={selectTemplate}
          onCreate={() => setWizard({ mode: 'manual' })}
          onAgentImport={() => setWizard({ mode: 'agent' })}
          onTemplateImport={() => setTemplateImportOpen(true)}
          onReset={() => {
            if (!window.confirm('Reset System Designer demo data?')) return;
            const next = createDemoState();
            persist(next, 'Demo data reset.');
            setScope('current');
            setSelectedTemplateId(null);
          }}
        />

        {feedback ? <div className={styles.toast} role="status"><span>{feedback}</span><button type="button" aria-label="Dismiss message" onClick={() => setFeedback(null)}>×</button></div> : null}

        {scope !== 'current' ? templatePreview : selectedSystem ? (
          <SystemDetail
            key={selectedSystem.id}
            state={state}
            system={selectedSystem}
            onDirtyChange={setDirty}
            onSave={(draft) => {
              try {
                persist(updateSystem(state, selectedSystem.id, draft, new Date().toISOString()), 'Changes saved.');
              } catch (error) {
                setFeedback(error instanceof Error ? error.message : 'Changes could not be saved.');
              }
            }}
            onFinalize={() => persist(finalizeSystem(state, selectedSystem.id, new Date().toISOString()), 'System finalized.')}
            onSaveTemplate={() => setSaveTemplateOpen(true)}
            onShare={() => setShareOpen(true)}
            onDelete={() => setDeleteOpen(true)}
          />
        ) : <main className={styles.detail} aria-label="System details"><div className={styles.workspaceEmpty}><h2>No systems yet</h2><p>Create a system or import a template to begin.</p></div></main>}
      </div>

      {wizard ? <SystemWizard mode={wizard.mode} systems={state.systems} initialDraft={wizard.draft} onCreate={createFromWizard} onCancel={() => setWizard(null)} /> : null}
      {templateImportOpen ? <TemplateImportDialog templates={state.templates} onUse={openTemplateWizard} onCancel={() => setTemplateImportOpen(false)} /> : null}
      {saveTemplateOpen && selectedSystem ? <SaveTemplateDialog system={selectedSystem} onCancel={() => setSaveTemplateOpen(false)} onSave={(input) => {
        try {
          persist(createTemplate(state, selectedSystem.id, input, { id: localId('template'), now: new Date().toISOString() }), 'Template saved to My templates.');
          setSaveTemplateOpen(false);
        } catch (error) {
          setFeedback(error instanceof Error ? error.message : 'Template could not be saved.');
        }
      }} /> : null}
      {shareOpen && selectedSystem ? <ShareSystemDialog system={selectedSystem} onCancel={() => setShareOpen(false)} onShare={() => {
        const created = createTemplate(state, selectedSystem.id, { name: `${selectedSystem.name} — shared copy`, description: selectedSystem.description }, { id: localId('shared-template'), now: new Date().toISOString() });
        const sharedId = created.templates.at(-1)?.id;
        const next = { ...created, templates: created.templates.map((template) => template.id === sharedId ? { ...template, source: 'shared' as const } : template) };
        persist(next, 'Shared a read-only system snapshot.');
        setShareOpen(false);
      }} /> : null}
      {deleteOpen && selectedSystem ? <DeleteSystemDialog system={selectedSystem} inboundNames={inbound.map((system) => system.name)} onCancel={() => setDeleteOpen(false)} onDelete={() => {
        persist(deleteSystem(state, selectedSystem.id), 'System deleted.');
        setDeleteOpen(false);
      }} /> : null}
    </div>
  );
}
