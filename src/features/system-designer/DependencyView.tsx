'use client';

import { useState } from 'react';
import { selectInboundReferences, type SystemDesignerState, type SystemRecord } from './model';
import styles from './SystemDesigner.module.css';

export function DependencyView({ state, system, onEdit }: { state: SystemDesignerState; system: SystemRecord; onEdit: () => void }) {
  const [view, setView] = useState<'list' | 'graph'>('list');
  const inbound = selectInboundReferences(state, system.id);
  const dependencies = system.dependencies.flatMap((dependency) => {
    const target = state.systems.find((candidate) => candidate.id === dependency.systemId);
    return target ? [{ target, purpose: dependency.purpose }] : [];
  });

  return (
    <section className={styles.dependencyView} role="tabpanel">
      <header className={styles.sectionBar}>
        <div><span className={styles.kicker}>Architecture map</span><h3>System relationships</h3></div>
        <div className={styles.relationshipControls}>
          <div className={styles.segmented} aria-label="Relationship view">
            <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>List view</button>
            <button type="button" aria-pressed={view === 'graph'} onClick={() => setView('graph')}>Graph view</button>
          </div>
          <button type="button" className={styles.secondaryButton} onClick={onEdit}>Edit relationships</button>
        </div>
      </header>

      {view === 'list' ? (
        <div className={styles.dependencyColumns}>
          <section>
            <div className={styles.dependencyHeading}><h4>Depends on</h4><span>{dependencies.length}</span></div>
            {dependencies.length ? dependencies.map(({ target, purpose }) => (
              <article className={styles.dependencyCard} key={target.id}>
                <span className={styles.nodeMark} aria-hidden>→</span>
                <div><strong>{target.name}</strong><small>{target.category}</small><p>{purpose || 'Purpose not documented.'}</p></div>
              </article>
            )) : <div className={styles.inlineEmpty}>This system has no outgoing dependencies.</div>}
          </section>
          <section>
            <div className={styles.dependencyHeading}><h4>Used by</h4><span>{inbound.length}</span></div>
            {inbound.length ? inbound.map((source) => (
              <article className={styles.dependencyCard} key={source.id}>
                <span className={`${styles.nodeMark} ${styles.nodeMarkInbound}`} aria-hidden>←</span>
                <div><strong>{source.name}</strong><small>{source.category}</small><p>{source.baseSystemId === system.id ? 'Uses this system as its base.' : source.dependencies.find((item) => item.systemId === system.id)?.purpose || 'References this system.'}</p></div>
              </article>
            )) : <div className={styles.inlineEmpty}>No other system references this one.</div>}
          </section>
        </div>
      ) : (
        <div className={styles.graphCanvas} role="img" aria-label={`Dependency graph for ${system.name}`}>
          <div className={styles.graphRail} aria-hidden />
          <div className={styles.graphColumn}>
            <span className={styles.graphLabel}>INPUTS</span>
            {dependencies.length ? dependencies.map(({ target }) => <div className={styles.graphNode} key={target.id}><small>{target.category}</small><strong>{target.name}</strong></div>) : <div className={styles.graphEmptyNode}>No dependencies</div>}
          </div>
          <div className={styles.graphCurrent}>
            <span>CURRENT</span>
            <strong>{system.name}</strong>
            <small>{system.category}</small>
          </div>
          <div className={styles.graphColumn}>
            <span className={styles.graphLabel}>CONSUMERS</span>
            {inbound.length ? inbound.map((source) => <div className={`${styles.graphNode} ${styles.graphNodeInbound}`} key={source.id}><small>{source.category}</small><strong>{source.name}</strong></div>) : <div className={styles.graphEmptyNode}>No consumers</div>}
          </div>
        </div>
      )}
    </section>
  );
}
