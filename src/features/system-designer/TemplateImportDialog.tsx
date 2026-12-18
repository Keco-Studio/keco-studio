'use client';

import { useState } from 'react';
import type { SystemTemplate } from './model';
import styles from './SystemDesigner.module.css';

export function TemplateImportDialog({ templates, onUse, onCancel }: { templates: SystemTemplate[]; onUse: (template: SystemTemplate) => void; onCancel: () => void }) {
  const [selectedId, setSelectedId] = useState(templates[0]?.id ?? '');
  const selected = templates.find((template) => template.id === selectedId) ?? null;
  return (
    <div className={styles.modalBackdrop} role="presentation">
      <section className={`${styles.compactDialog} ${styles.templateDialog}`} role="dialog" aria-modal="true" aria-labelledby="template-import-title">
        <header><div><span className={styles.kicker}>Reusable architecture</span><h2 id="template-import-title">Import a system template</h2></div><button type="button" aria-label="Close dialog" onClick={onCancel}>×</button></header>
        <div className={styles.templateDialogBody}>
          <div className={styles.templateChoices}>
            {templates.map((template) => <button type="button" aria-label={template.name} aria-pressed={template.id === selectedId} key={template.id} onClick={() => setSelectedId(template.id)}><span>{template.source === 'mine' ? 'My template' : 'Shared'}</span><strong>{template.name}</strong><small>{template.category}</small></button>)}
          </div>
          {selected ? <article className={styles.templatePreview}><span className={styles.kicker}>Preview</span><h3>{selected.sourceSystemName}</h3><p>{selected.systemDescription}</p><dl><div><dt>Scope</dt><dd>{selected.applicableScope}</dd></div><div><dt>Rules</dt><dd>{Object.values(selected.rules).filter(Boolean).length} structured sections</dd></div><div><dt>Relationships</dt><dd>{selected.dependencyBlueprints.length} {selected.dependencyBlueprints.length === 1 ? 'dependency blueprint' : 'dependency blueprints'}</dd></div></dl>{selected.dependencyBlueprints.map((item) => <div className={styles.blueprint} key={item.targetName}><strong>{item.targetName}</strong><span>{item.purpose}</span></div>)}</article> : null}
        </div>
        <footer className={styles.dialogFooter}><button type="button" className={styles.secondaryButton} onClick={onCancel}>Cancel</button><button type="button" className={styles.primaryButton} disabled={!selected} onClick={() => selected && onUse(selected)}>Use this template</button></footer>
      </section>
    </div>
  );
}
