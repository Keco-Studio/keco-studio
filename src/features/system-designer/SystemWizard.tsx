'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  SYSTEM_CATEGORIES,
  applyBaseSystem,
  validateSystemName,
  type DependencyEdge,
  type SystemCategory,
  type SystemDraft,
  type SystemRecord,
} from './model';
import styles from './SystemDesigner.module.css';

export type WizardMode = 'manual' | 'agent' | 'template';

type Props = {
  mode: WizardMode;
  systems: SystemRecord[];
  initialDraft?: SystemDraft;
  onCreate: (draft: SystemDraft) => void;
  onCancel: () => void;
};

const emptyDraft: SystemDraft = {
  name: '',
  category: 'Core Gameplay',
  applicableScope: '',
  description: '',
  rules: { triggers: '', effects: '', parameters: '', boundaries: '' },
  baseSystemId: null,
  dependencies: [],
};

const agentDraft: SystemDraft = {
  name: 'Endless Runner System',
  category: 'Core Gameplay',
  applicableScope: 'Single-player session-based runner levels',
  description: 'Coordinates forward movement, obstacle checks, scoring, and run completion.',
  rules: {
    triggers: 'Start when the runner enters a playable lane and the countdown reaches zero.',
    effects: 'Move the runner forward, resolve obstacle contact, update score, and end the run.',
    parameters: 'Base speed: 8 m/s. Speed increases every 30 seconds. Three obstacle lanes.',
    boundaries: 'The run ends after a fatal collision or when the finish marker is crossed.',
  },
  baseSystemId: null,
  dependencies: [],
};

const steps = ['Basic information', 'AI generated rules', 'Relationships', 'Review and create'] as const;
const generationPhases = ['Analyze system intent', 'Structure behavior rules', 'Check boundaries', 'Rules ready'];

function ruleWordCount(draft: SystemDraft): number {
  return Object.values(draft.rules).join(' ').trim().split(/\s+/).filter(Boolean).length;
}

function createDemoRules(draft: SystemDraft, guidance: string): SystemDraft['rules'] {
  const scope = draft.applicableScope.trim() || 'the defined gameplay scope';
  const ownership = draft.description.trim() || draft.name.trim();
  const focus = guidance.trim() ? ` Generation focus: ${guidance.trim()}` : '';
  return {
    triggers: `When ${draft.name.trim()} is activated within ${scope}, validate its prerequisites and required inputs before execution.${focus}`,
    effects: `Apply ${ownership} and publish the resolved state changes to dependent systems. Keep the result consistent across the full ${scope} lifecycle.`,
    parameters: `Define tunable values for ${draft.category.toLowerCase()} behavior. Document each value's default, allowed range, and the point at which it is evaluated.`,
    boundaries: `This system owns ${ownership} within ${scope}. Reject invalid inputs without partial updates, and leave adjacent system responsibilities to their owners.`,
  };
}

export function SystemWizard({ mode, systems, initialDraft, onCreate, onCancel }: Props) {
  const [step, setStep] = useState(mode === 'manual' ? 0 : mode === 'agent' ? 1 : 2);
  const [draft, setDraft] = useState<SystemDraft>(() => ({
    ...(initialDraft ?? (mode === 'agent' ? agentDraft : emptyDraft)),
    rules: { ...(initialDraft ?? (mode === 'agent' ? agentDraft : emptyDraft)).rules },
    dependencies: (initialDraft ?? (mode === 'agent' ? agentDraft : emptyDraft)).dependencies.map((item) => ({ ...item })),
  }));
  const [generationGuidance, setGenerationGuidance] = useState('');
  const [generationStep, setGenerationStep] = useState(mode === 'agent' ? generationPhases.length : -1);
  const [rulesReady, setRulesReady] = useState(mode === 'agent');
  const generating = generationStep >= 0 && generationStep < generationPhases.length;

  useEffect(() => {
    if (generationStep < 0 || generationStep >= generationPhases.length) return;
    const timer = window.setTimeout(() => {
      if (generationStep + 1 < generationPhases.length) {
        setGenerationStep(generationStep + 1);
        return;
      }
      setDraft((current) => ({ ...current, rules: createDemoRules(current, generationGuidance) }));
      setRulesReady(true);
      setGenerationStep(generationPhases.length);
    }, 520);
    return () => window.clearTimeout(timer);
  }, [generationStep, generationGuidance]);
  const [nameTouched, setNameTouched] = useState(mode !== 'manual');
  const nameError = validateSystemName(systems, draft.name);
  const finalizedBases = systems.filter((system) => system.status === 'final');
  const selectedDependencyIds = useMemo(
    () => new Set(draft.dependencies.map((dependency) => dependency.systemId)),
    [draft.dependencies],
  );

  const updateDependency = (systemId: string, checked: boolean) => {
    setDraft((current) => ({
      ...current,
      dependencies: checked
        ? [...current.dependencies, { systemId, purpose: '' }]
        : current.dependencies.filter((dependency) => dependency.systemId !== systemId),
    }));
  };

  const updateDependencyPurpose = (systemId: string, purpose: string) => {
    setDraft((current) => ({
      ...current,
      dependencies: current.dependencies.map((dependency) =>
        dependency.systemId === systemId ? { ...dependency, purpose } : dependency),
    }));
  };

  const changeBase = (baseSystemId: string) => {
    if (!baseSystemId) {
      setDraft((current) => ({ ...current, baseSystemId: null }));
      return;
    }
    const base = finalizedBases.find((candidate) => candidate.id === baseSystemId);
    if (base) setDraft((current) => applyBaseSystem(current, base));
  };

  const startRuleGeneration = () => {
    setRulesReady(false);
    setGenerationStep(0);
  };

  const next = () => setStep((current) => Math.min(3, current + 1));
  const back = () => setStep((current) => Math.max(0, current - 1));
  const ruleSectionCount = Object.values(draft.rules).filter((value) => value.trim()).length;

  return (
    <main className={styles.wizard} aria-labelledby="system-wizard-title">
        <header className={styles.wizardHeader}>
          <div>
            <span className={styles.kicker}>{mode === 'agent' ? 'Agent import' : mode === 'template' ? 'Template import' : 'New architecture component'}</span>
            <h1 id="system-wizard-title">Create System Designer system</h1>
            <p>Define the system, generate its rules, and map how it connects to the project.</p>
          </div>
          <button type="button" className={styles.secondaryButton} onClick={onCancel}>Back to systems</button>
        </header>

        <ol className={styles.stepper} aria-label="Creation stages">
          {steps.map((label, index) => (
            <li data-state={index === step ? 'active' : index < step ? 'complete' : 'upcoming'} key={label}>
              <span>{index < step ? '✓' : index + 1}</span>{label}
            </li>
          ))}
        </ol>

        <div className={styles.wizardBody}>
          {step === 0 ? (
            <section className={styles.wizardSection} aria-labelledby="basic-heading">
              <div className={styles.sectionIntro}><span className={styles.kicker}>Step 1</span><h3 id="basic-heading">Basic information</h3><p>Define what this system owns before describing how it behaves.</p></div>
              <div className={styles.formGrid}>
                <label className={styles.field}>System name <b aria-hidden>*</b>
                  <input
                    aria-label="System name"
                    value={draft.name}
                    onBlur={() => setNameTouched(true)}
                    onChange={(event) => { setNameTouched(true); setDraft({ ...draft, name: event.target.value }); }}
                    placeholder="e.g. Combat System"
                  />
                  {nameTouched && nameError ? <span className={styles.fieldError}>{nameError}</span> : null}
                </label>
                <label className={styles.field}>System category
                  <select aria-label="System category" value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value as SystemCategory })}>
                    {SYSTEM_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                  </select>
                </label>
                <label className={`${styles.field} ${styles.fieldWide}`}>Applicable scope
                  <input aria-label="Applicable scope" value={draft.applicableScope} onChange={(event) => setDraft({ ...draft, applicableScope: event.target.value })} placeholder="Where and when this system is used" />
                </label>
                <label className={`${styles.field} ${styles.fieldWide}`}>System description
                  <textarea aria-label="System description" value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="What does the player do, and which rules belong here?" />
                </label>
              </div>
            </section>
          ) : null}

          {step === 1 ? (
            <section className={styles.wizardSection} aria-labelledby="rules-heading">
              <div className={styles.sectionIntro}><span className={styles.kicker}>Step 2</span><h3 id="rules-heading">Generate structured rules</h3><p>Turn the system definition into four editable behavior contracts.</p></div>
              <div className={styles.generationWorkbench}>
                <div className={styles.generationInput}>
                  <span className={styles.kicker}>Generation input</span>
                  <strong>{draft.name || 'Untitled system'}</strong>
                  <p>{draft.description || 'No system description provided.'}</p>
                  <small>{draft.category} · {draft.applicableScope || 'Scope not specified'}</small>
                  <label className={styles.field}>Additional generation guidance
                    <textarea aria-label="Additional generation guidance" value={generationGuidance} onChange={(event) => setGenerationGuidance(event.target.value)} placeholder="Optional: call out edge cases, pacing, or constraints." />
                  </label>
                </div>
                <div className={styles.generationPanel}>
                  <div className={styles.generationPanelHeader}><div><span className={styles.kicker}>Rule generation</span><h4>{rulesReady ? generationStep === generationPhases.length ? 'Rules ready' : 'Manual rule entry' : generating ? 'Building rule draft' : 'Ready to generate'}</h4></div><span className={styles.demoBadge}>Demo generation only</span></div>
                  <div className={styles.generationPhases} aria-live="polite">
                    {generationPhases.map((phase, index) => <div className={styles.generationPhase} data-state={generationStep >= generationPhases.length || index < generationStep ? 'complete' : index === generationStep ? 'active' : 'upcoming'} key={phase}><span>{generationStep >= generationPhases.length || index < generationStep ? '✓' : index + 1}</span>{phase}</div>)}
                  </div>
                  <div className={styles.generationActions}>
                    <button type="button" className={styles.primaryButton} disabled={generating} onClick={startRuleGeneration}>{rulesReady ? 'Regenerate rules' : 'Generate rules with AI'}</button>
                    {!rulesReady && !generating ? <button type="button" className={styles.secondaryButton} onClick={() => setRulesReady(true)}>Write rules manually</button> : null}
                  </div>
                  <p className={styles.generationDisclaimer}>This demo simulates AI output in your browser. No model or external service is called.</p>
                </div>
              </div>
              {mode === 'agent' && rulesReady ? <div className={styles.infoBanner}>Agent draft loaded. Review or edit each rule before continuing.</div> : null}
              {rulesReady ? <div className={styles.ruleGrid}>
                <label className={styles.ruleField}><span>01</span><strong>Trigger conditions</strong><small>When does this system run?</small>
                  <textarea aria-label="Trigger conditions" value={draft.rules.triggers} onChange={(event) => setDraft({ ...draft, rules: { ...draft.rules, triggers: event.target.value } })} />
                </label>
                <label className={styles.ruleField}><span>02</span><strong>Effects and state changes</strong><small>What changes after it runs?</small>
                  <textarea aria-label="Effects and state changes" value={draft.rules.effects} onChange={(event) => setDraft({ ...draft, rules: { ...draft.rules, effects: event.target.value } })} />
                </label>
                <label className={styles.ruleField}><span>03</span><strong>Parameters and ranges</strong><small>Which values can be tuned?</small>
                  <textarea aria-label="Parameters and ranges" value={draft.rules.parameters} onChange={(event) => setDraft({ ...draft, rules: { ...draft.rules, parameters: event.target.value } })} />
                </label>
                <label className={styles.ruleField}><span>04</span><strong>Boundaries and exceptions</strong><small>Where does ownership stop?</small>
                  <textarea aria-label="Boundaries and exceptions" value={draft.rules.boundaries} onChange={(event) => setDraft({ ...draft, rules: { ...draft.rules, boundaries: event.target.value } })} />
                </label>
              </div> : null}
            </section>
          ) : null}

          {step === 2 ? (
            <section className={styles.wizardSection} aria-labelledby="relationships-heading">
              <div className={styles.sectionIntro}><span className={styles.kicker}>Step 3</span><h3 id="relationships-heading">Relationships</h3><p>Choose a finalized base and describe every dependency.</p></div>
              <div className={styles.relationshipColumns}>
                <div className={styles.relationshipPanel}>
                  <label className={styles.field}>Base system
                    <select aria-label="Base system" value={draft.baseSystemId ?? ''} onChange={(event) => changeBase(event.target.value)}>
                      <option value="">Do not use a base</option>
                      {systems.map((system) => <option value={system.id} disabled={system.status !== 'final'} key={system.id}>{system.name}</option>)}
                    </select>
                  </label>
                  <p className={styles.helperText}>Only finalized systems can provide a reusable rule frame.</p>
                </div>
                <div className={styles.relationshipPanel}>
                  <div className={styles.panelTitle}><strong>Dependency systems</strong><span>{draft.dependencies.length} selected</span></div>
                  <div className={styles.dependencyPicker}>
                    {systems.map((system) => {
                      const checked = selectedDependencyIds.has(system.id);
                      const dependency = draft.dependencies.find((item) => item.systemId === system.id);
                      return (
                        <div className={checked ? styles.dependencyOptionActive : styles.dependencyOption} key={system.id}>
                          <label><input type="checkbox" aria-label={`Depends on ${system.name}`} checked={checked} onChange={(event) => updateDependency(system.id, event.target.checked)} /><span><strong>{system.name}</strong><small>{system.category}</small></span></label>
                          {checked ? <input aria-label={`Why ${draft.name || 'this system'} depends on ${system.name}`} value={dependency?.purpose ?? ''} onChange={(event) => updateDependencyPurpose(system.id, event.target.value)} placeholder="What does this dependency provide?" /> : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
                <aside className={styles.relationshipPanel}>
                  <div className={styles.panelTitle}><strong>Inbound references</strong><span>Read-only</span></div>
                  <div className={styles.inboundEmpty}>New systems have no inbound references yet.</div>
                </aside>
              </div>
            </section>
          ) : null}

          {step === 3 ? (
            <section className={styles.wizardSection} aria-labelledby="review-heading">
              <div className={styles.sectionIntro}><span className={styles.kicker}>Step 4</span><h3 id="review-heading">Review and create</h3><p>The system will enter the current project as a draft.</p></div>
              <div className={styles.reviewGrid}>
                <article><span>Identity</span><h4>{draft.name || 'Not provided'}</h4><dl><div><dt>Category</dt><dd>{draft.category}</dd></div><div><dt>Scope</dt><dd>{draft.applicableScope || 'Not provided'}</dd></div><div><dt>Description</dt><dd>{draft.description || 'Not provided'}</dd></div></dl></article>
                <article><span>Rules</span><h4>{ruleSectionCount} rule sections</h4><dl><div><dt>Word count</dt><dd>{ruleWordCount(draft)}</dd></div><div><dt>Trigger</dt><dd>{draft.rules.triggers || 'Not provided'}</dd></div></dl></article>
                <article><span>Architecture</span><h4>{draft.dependencies.length} {draft.dependencies.length === 1 ? 'dependency' : 'dependencies'}</h4><dl><div><dt>Base</dt><dd>{systems.find((system) => system.id === draft.baseSystemId)?.name ?? 'No base'}</dd></div>{draft.dependencies.map((dependency: DependencyEdge) => <div key={dependency.systemId}><dt>{systems.find((system) => system.id === dependency.systemId)?.name}</dt><dd>{dependency.purpose || 'Purpose not provided'}</dd></div>)}</dl></article>
              </div>
            </section>
          ) : null}
        </div>

        <footer className={styles.wizardFooter}>
          <button type="button" className={styles.secondaryButton} onClick={step === 0 ? onCancel : back}>{step === 0 ? 'Cancel' : 'Back'}</button>
          {step === 0 ? <button type="button" className={styles.primaryButton} disabled={Boolean(nameError)} onClick={next}>Next: AI rules</button> : null}
          {step === 1 ? <button type="button" className={styles.primaryButton} disabled={!rulesReady} onClick={next}>Next: Relationships</button> : null}
          {step === 2 ? <button type="button" className={styles.primaryButton} onClick={next}>Next: Review</button> : null}
          {step === 3 ? <button type="button" className={styles.primaryButton} disabled={Boolean(nameError)} onClick={() => onCreate(draft)}>Create system</button> : null}
        </footer>
    </main>
  );
}
