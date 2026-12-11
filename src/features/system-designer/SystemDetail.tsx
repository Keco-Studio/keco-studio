'use client';

import { useEffect, useState } from 'react';
import { DependencyView } from './DependencyView';
import { SYSTEM_CATEGORIES, applyBaseSystem, type SystemCategory, type SystemDesignerState, type SystemDraft, type SystemRecord } from './model';
import styles from './SystemDesigner.module.css';

type DetailTab = 'overview' | 'rules' | 'relationships' | 'templates';

const tabLabels: Array<{ id: DetailTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'rules', label: 'Rules' },
  { id: 'relationships', label: 'Relationships' },
  { id: 'templates', label: 'Templates & projects' },
];

type Props = {
  state: SystemDesignerState;
  system: SystemRecord;
  onSave: (draft: SystemDraft) => void;
  onFinalize: () => void;
  onSaveTemplate: () => void;
  onShare: () => void;
  onDelete: () => void;
  onDirtyChange: (dirty: boolean) => void;
};

function toDraft(system: SystemRecord): SystemDraft {
  return {
    name: system.name,
    category: system.category,
    applicableScope: system.applicableScope,
    description: system.description,
    rules: { ...system.rules },
    baseSystemId: system.baseSystemId,
    dependencies: system.dependencies.map((item) => ({ ...item })),
  };
}

export function SystemDetail(props: Props) {
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [editing, setEditing] = useState<'basic' | 'rules' | 'relationships' | null>(null);
  const [draft, setDraft] = useState<SystemDraft>(() => toDraft(props.system));
  const [dirty, setDirty] = useState(false);

  useEffect(() => props.onDirtyChange(dirty), [dirty, props]);

  const editDraft = (next: SystemDraft) => {
    setDraft(next);
    setDirty(true);
  };
  const save = () => {
    props.onSave(draft);
    setDirty(false);
    setEditing(null);
  };
  const cancel = () => {
    setDraft(toDraft(props.system));
    setDirty(false);
    setEditing(null);
  };
  const changeTab = (tab: DetailTab) => {
    if (tab === activeTab) return;
    if (dirty && !window.confirm('Discard unsaved System Designer changes?')) return;
    if (dirty) cancel();
    setActiveTab(tab);
  };
  const dependencyCandidates = props.state.systems.filter((system) => system.id !== props.system.id);
  const toggleDependency = (systemId: string, checked: boolean) => {
    editDraft({
      ...draft,
      dependencies: checked
        ? [...draft.dependencies, { systemId, purpose: '' }]
        : draft.dependencies.filter((dependency) => dependency.systemId !== systemId),
    });
  };
  const updateDependencyPurpose = (systemId: string, purpose: string) => {
    editDraft({
      ...draft,
      dependencies: draft.dependencies.map((dependency) => dependency.systemId === systemId ? { ...dependency, purpose } : dependency),
    });
  };
  const changeBase = (baseId: string) => {
    if (!baseId) {
      editDraft({ ...draft, baseSystemId: null });
      return;
    }
    const base = dependencyCandidates.find((candidate) => candidate.id === baseId);
    if (base) editDraft(applyBaseSystem(draft, base));
  };
  const modified = new Date(props.system.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  return (
    <main className={styles.detail} aria-label="System details">
      <header className={styles.detailHeader}>
        <div className={styles.detailIdentity}>
          <span className={styles.kicker}>Current project / Aurora Protocol</span>
          <div className={styles.titleLine}><h2>{props.system.name}</h2><span className={props.system.status === 'final' ? styles.statusFinal : styles.statusDraft}>{props.system.status === 'final' ? 'Final' : 'Draft'}</span>{dirty ? <span className={styles.unsavedBadge}>Unsaved</span> : null}</div>
          <p>{props.system.applicableScope || 'Scope not documented'} · {props.system.category} · Modified {modified}</p>
        </div>
        <div className={styles.detailActions}>
          {props.system.status === 'draft' ? <button type="button" className={styles.primaryButton} onClick={props.onFinalize}>Finalize system</button> : null}
          <button type="button" onClick={() => { setActiveTab('overview'); setEditing('basic'); }}>Edit basic information</button>
          <button type="button" disabled={props.system.status !== 'final'} title={props.system.status !== 'final' ? 'Finalize this system first' : undefined} onClick={props.onSaveTemplate}>Save as template</button>
          <button type="button" aria-label="Share system" disabled={props.system.status !== 'final'} onClick={props.onShare}>Share</button>
          <button type="button" className={styles.deleteAction} aria-label="Delete system" onClick={props.onDelete}>Delete</button>
        </div>
      </header>

      <nav className={styles.detailTabs} role="tablist" aria-label="System detail views">
        {tabLabels.map((tab) => <button type="button" role="tab" aria-selected={activeTab === tab.id} key={tab.id} onClick={() => changeTab(tab.id)}>{tab.label}</button>)}
      </nav>

      <div className={styles.detailBody}>
        {activeTab === 'overview' ? (
          <section className={styles.overview} role="tabpanel">
            <div className={styles.sectionBar}><div><span className={styles.kicker}>System contract</span><h3>What this system owns</h3></div>{editing !== 'basic' ? <button type="button" onClick={() => setEditing('basic')}>Edit overview</button> : null}</div>
            {editing === 'basic' ? <div className={styles.editorCard}>
              <div className={styles.formGrid}>
                <label className={styles.field}>System name<input aria-label="System name" value={draft.name} onChange={(event) => editDraft({ ...draft, name: event.target.value })} /></label>
                <label className={styles.field}>System category<select aria-label="System category" value={draft.category} onChange={(event) => editDraft({ ...draft, category: event.target.value as SystemCategory })}>{SYSTEM_CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></label>
                <label className={`${styles.field} ${styles.fieldWide}`}>Applicable scope<input aria-label="Applicable scope" value={draft.applicableScope} onChange={(event) => editDraft({ ...draft, applicableScope: event.target.value })} /></label>
                <label className={`${styles.field} ${styles.fieldWide}`}>System description<textarea aria-label="System description" value={draft.description} onChange={(event) => editDraft({ ...draft, description: event.target.value })} /></label>
              </div>
              <div className={styles.editorActions}><button type="button" className={styles.secondaryButton} onClick={cancel}>Cancel</button><button type="button" className={styles.primaryButton} disabled={!draft.name.trim()} onClick={save}>Save changes</button></div>
            </div> : <>
              <div className={styles.overviewLead}><article><span>Description</span><p>{props.system.description || 'Not documented'}</p></article><article><span>Applicable scope</span><p>{props.system.applicableScope || 'Not documented'}</p></article></div>
              <div className={styles.ruleSummary}>{Object.entries(props.system.rules).map(([key, value], index) => <article key={key}><span>0{index + 1}</span><div><strong>{key === 'triggers' ? 'Trigger conditions' : key === 'effects' ? 'Effects & state' : key === 'parameters' ? 'Parameters & ranges' : 'Boundaries & exceptions'}</strong><p>{value || 'Not documented'}</p></div></article>)}</div>
            </>}
          </section>
        ) : null}

        {activeTab === 'rules' ? (
          <section className={styles.rulesDetail} role="tabpanel">
            <div className={styles.sectionBar}><div><span className={styles.kicker}>Behavior contract</span><h3>Structured rules</h3></div>{editing !== 'rules' ? <button type="button" onClick={() => setEditing('rules')}>Edit rules</button> : null}</div>
            {editing === 'rules' ? <div className={styles.ruleGrid}>{([
              ['triggers', 'Trigger conditions'], ['effects', 'Effects and state changes'], ['parameters', 'Parameters and ranges'], ['boundaries', 'Boundaries and exceptions'],
            ] as const).map(([key, label], index) => <label className={styles.ruleField} key={key}><span>0{index + 1}</span><strong>{label}</strong><small>Editable rule section</small><textarea aria-label={label} value={draft.rules[key]} onChange={(event) => editDraft({ ...draft, rules: { ...draft.rules, [key]: event.target.value } })} /></label>)}<div className={`${styles.editorActions} ${styles.fieldWide}`}><button type="button" className={styles.secondaryButton} onClick={cancel}>Cancel</button><button type="button" className={styles.primaryButton} onClick={save}>Save changes</button></div></div> : <div className={styles.rulesReading}>{Object.entries(props.system.rules).map(([key, value], index) => <article key={key}><span>Rule section / 0{index + 1}</span><h4>{key === 'triggers' ? 'Trigger conditions' : key === 'effects' ? 'Effects and state changes' : key === 'parameters' ? 'Parameters and ranges' : 'Boundaries and exceptions'}</h4><p>{value || 'Not documented'}</p></article>)}</div>}
          </section>
        ) : null}

        {activeTab === 'relationships' ? editing === 'relationships' ? (
          <section className={styles.dependencyView} role="tabpanel">
            <div className={styles.sectionBar}><div><span className={styles.kicker}>Architecture editor</span><h3>Edit relationships</h3></div></div>
            <div className={styles.relationshipEditGrid}>
              <section className={styles.editorCard}>
                <label className={styles.field}>Base system<select aria-label="Base system" value={draft.baseSystemId ?? ''} onChange={(event) => changeBase(event.target.value)}><option value="">Do not use a base</option>{dependencyCandidates.map((candidate) => <option value={candidate.id} disabled={candidate.status !== 'final'} key={candidate.id}>{candidate.name}</option>)}</select></label>
                <p className={styles.helperText}>Selecting a finalized base inherits its rule frame and dependencies.</p>
              </section>
              <section className={styles.editorCard}>
                <div className={styles.panelTitle}><strong>Dependency systems</strong><span>{draft.dependencies.length} selected</span></div>
                <div className={styles.dependencyPicker}>{dependencyCandidates.map((candidate) => {
                  const dependency = draft.dependencies.find((item) => item.systemId === candidate.id);
                  return <div className={dependency ? styles.dependencyOptionActive : styles.dependencyOption} key={candidate.id}><label><input type="checkbox" aria-label={`Depends on ${candidate.name}`} checked={Boolean(dependency)} onChange={(event) => toggleDependency(candidate.id, event.target.checked)} /><span><strong>{candidate.name}</strong><small>{candidate.category}</small></span></label>{dependency ? <input aria-label={`Why ${draft.name} depends on ${candidate.name}`} value={dependency.purpose} onChange={(event) => updateDependencyPurpose(candidate.id, event.target.value)} placeholder="What does this dependency provide?" /> : null}</div>;
                })}</div>
              </section>
            </div>
            <div className={styles.editorActions}><button type="button" className={styles.secondaryButton} onClick={cancel}>Cancel</button><button type="button" className={styles.primaryButton} onClick={save}>Save changes</button></div>
          </section>
        ) : <DependencyView state={props.state} system={props.system} onEdit={() => setEditing('relationships')} /> : null}

        {activeTab === 'templates' ? (
          <section className={styles.templateProjects} role="tabpanel">
            <div className={styles.sectionBar}><div><span className={styles.kicker}>Reuse footprint</span><h3>Templates & projects</h3></div></div>
            <div className={styles.projectGrid}>
              <article><span>Projects</span><h4>{props.system.projectIds.length}</h4>{props.system.projectIds.map((projectId) => <p key={projectId}>{projectId === 'project-aurora' ? 'Aurora Protocol' : 'Rift Tactics'}</p>)}</article>
              <article><span>Template status</span><h4>{props.state.templates.some((template) => template.sourceSystemName === props.system.name) ? 'Saved' : 'Not saved'}</h4><p>{props.system.status === 'final' ? 'This finalized system can be reused as a template.' : 'Finalize before creating a template.'}</p></article>
              <article><span>Change record</span><h4>{props.system.changes.length}</h4>{props.system.changes.slice().reverse().map((change) => <p key={change.at}>{change.summary} <small>{new Date(change.at).toLocaleDateString()}</small></p>)}</article>
            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}
