'use client';

import {
  SYSTEM_CATEGORIES,
  filterSystems,
  selectInboundReferences,
  type SystemCategory,
  type SystemDesignerState,
} from './model';
import styles from './SystemDesigner.module.css';

export type LibraryScope = 'current' | 'mine' | 'shared';

type Props = {
  state: SystemDesignerState;
  scope: LibraryScope;
  query: string;
  category: SystemCategory | 'All';
  selectedId: string | null;
  onScopeChange: (scope: LibraryScope) => void;
  onQueryChange: (query: string) => void;
  onCategoryChange: (category: SystemCategory | 'All') => void;
  onSelectSystem: (id: string) => void;
  onSelectTemplate: (id: string) => void;
  onCreate: () => void;
  onAgentImport: () => void;
  onTemplateImport: () => void;
  onReset: () => void;
};

const scopeLabels: Array<{ id: LibraryScope; label: string }> = [
  { id: 'current', label: 'Current project' },
  { id: 'mine', label: 'My templates' },
  { id: 'shared', label: 'Shared with me' },
];

export function SystemLibrary(props: Props) {
  const systems = filterSystems(props.state.systems, props.query, props.category);
  const normalizedQuery = props.query.trim().toLowerCase();
  const templates = props.state.templates.filter((template) => {
    if (template.source !== props.scope) return false;
    if (props.category !== 'All' && template.category !== props.category) return false;
    if (!normalizedQuery) return true;
    return [template.name, template.category, template.description, template.sourceSystemName]
      .join(' ')
      .toLowerCase()
      .includes(normalizedQuery);
  });
  const visibleCount = props.scope === 'current' ? systems.length : templates.length;

  return (
    <aside className={styles.library} aria-label="System library">
      <header className={styles.libraryHeader}>
        <div>
          <span className={styles.kicker}>Architecture workspace</span>
          <h1>System Designer</h1>
        </div>
        <button className={styles.iconButton} type="button" aria-label="New system" title="New system" onClick={props.onCreate}>
          <span aria-hidden>＋</span>
        </button>
      </header>

      <div className={styles.libraryQuickActions} aria-label="Import actions">
        <button type="button" onClick={props.onAgentImport}>Import Agent draft</button>
        <button type="button" onClick={props.onTemplateImport}>Import template</button>
      </div>

      <div className={styles.scopeTabs} role="tablist" aria-label="System source">
        {scopeLabels.map((scope) => {
          const count = scope.id === 'current'
            ? props.state.systems.length
            : props.state.templates.filter((template) => template.source === scope.id).length;
          return (
            <button
              type="button"
              role="tab"
              aria-selected={props.scope === scope.id}
              className={props.scope === scope.id ? styles.scopeTabActive : styles.scopeTab}
              key={scope.id}
              onClick={() => props.onScopeChange(scope.id)}
            >
              {scope.label}<span>{count}</span>
            </button>
          );
        })}
      </div>

      <div className={styles.libraryFilters}>
        <label className={styles.searchField}>
          <span aria-hidden>⌕</span>
          <span className={styles.srOnly}>Search systems</span>
          <input
            type="search"
            aria-label="Search systems"
            placeholder="Search by name or type"
            value={props.query}
            onChange={(event) => props.onQueryChange(event.target.value)}
          />
        </label>
        <label className={styles.categoryField}>
          <span className={styles.srOnly}>Filter by category</span>
          <select
            aria-label="Filter by category"
            value={props.category}
            onChange={(event) => props.onCategoryChange(event.target.value as SystemCategory | 'All')}
          >
            <option value="All">All categories</option>
            {SYSTEM_CATEGORIES.map((category) => <option value={category} key={category}>{category}</option>)}
          </select>
        </label>
      </div>

      <div className={styles.resultMeta}>
        <span>{visibleCount} {visibleCount === 1 ? 'item' : 'items'}</span>
        <button type="button" onClick={props.onReset}>Reset demo</button>
      </div>

      <div className={styles.libraryList}>
        {visibleCount === 0 ? (
          <div className={styles.emptyState}>
            <div className={styles.emptyGlyph} aria-hidden>⌁</div>
            <strong>No systems match these filters.</strong>
            <span>Try another name or category.</span>
          </div>
        ) : null}

        {props.scope === 'current' ? systems.map((system) => {
          const inboundCount = selectInboundReferences(props.state, system.id).length;
          return (
            <button
              type="button"
              aria-label={system.name}
              aria-pressed={props.selectedId === system.id}
              className={props.selectedId === system.id ? styles.systemCardActive : styles.systemCard}
              key={system.id}
              onClick={() => props.onSelectSystem(system.id)}
            >
              <span className={styles.cardTopline}>
                <strong>{system.name}</strong>
                <span className={styles.referenceCount}>{inboundCount} {inboundCount === 1 ? 'reference' : 'references'}</span>
              </span>
              <span className={styles.cardCategory}>{system.category}</span>
              <span className={styles.cardDescription}>{system.description}</span>
              <span className={styles.cardFooter}><i data-status={system.status} />{system.status === 'final' ? 'Final' : 'Draft'}</span>
            </button>
          );
        }) : templates.map((template) => (
          <button
            type="button"
            aria-label={template.name}
            aria-pressed={props.selectedId === template.id}
            className={props.selectedId === template.id ? styles.systemCardActive : styles.systemCard}
            key={template.id}
            onClick={() => props.onSelectTemplate(template.id)}
          >
            <span className={styles.cardTopline}><strong>{template.name}</strong><span className={styles.templateMark}>Template</span></span>
            <span className={styles.cardCategory}>{template.category}</span>
            <span className={styles.cardDescription}>{template.description}</span>
            <span className={styles.cardFooter}>Read-only · Import to edit</span>
          </button>
        ))}
      </div>

      <footer className={styles.libraryFooter}>
        <button type="button" aria-label="New system" onClick={props.onCreate}><span aria-hidden>＋</span> New system</button>
      </footer>
    </aside>
  );
}
