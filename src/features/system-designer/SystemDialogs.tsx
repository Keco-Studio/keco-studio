'use client';

import { useState } from 'react';
import { SYSTEM_CATEGORIES, type SystemCategory, type SystemRecord } from './model';
import styles from './SystemDesigner.module.css';

function DialogShell({ title, children, onCancel }: { title: string; children: React.ReactNode; onCancel: () => void }) {
  const titleId = `dialog-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <div className={styles.modalBackdrop} role="presentation">
      <section className={styles.compactDialog} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header><h2 id={titleId}>{title}</h2><button type="button" aria-label="Close dialog" onClick={onCancel}>×</button></header>
        {children}
      </section>
    </div>
  );
}

export function SaveTemplateDialog({ system, onSave, onCancel }: {
  system: SystemRecord;
  onSave: (input: { name: string; description: string; category: SystemCategory }) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(`${system.name} Template`);
  const [description, setDescription] = useState(system.description);
  const [category, setCategory] = useState<SystemCategory>(system.category);
  return (
    <DialogShell title="Save as template" onCancel={onCancel}>
      <div className={styles.dialogBody}>
        <label className={styles.field}>Template name<input aria-label="Template name" value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className={styles.field}>Category<select aria-label="Template category" value={category} onChange={(event) => setCategory(event.target.value as SystemCategory)}>{SYSTEM_CATEGORIES.map((option) => <option key={option}>{option}</option>)}</select></label>
        <label className={styles.field}>Template description<textarea aria-label="Template description" value={description} onChange={(event) => setDescription(event.target.value)} /></label>
        <p className={styles.helperText}>The snapshot keeps rule structure and dependency names, but no project asset references.</p>
      </div>
      <footer className={styles.dialogFooter}><button type="button" className={styles.secondaryButton} onClick={onCancel}>Cancel</button><button type="button" className={styles.primaryButton} disabled={!name.trim()} onClick={() => onSave({ name, description, category })}>Save template</button></footer>
    </DialogShell>
  );
}

export function ShareSystemDialog({ system, onShare, onCancel }: { system: SystemRecord; onShare: () => void; onCancel: () => void }) {
  return (
    <DialogShell title={`Share ${system.name}?`} onCancel={onCancel}>
      <div className={styles.dialogBody}><p>Share a read-only template snapshot. Teammates must import a copy before they can edit it.</p></div>
      <footer className={styles.dialogFooter}><button type="button" className={styles.secondaryButton} onClick={onCancel}>Cancel</button><button type="button" className={styles.primaryButton} onClick={onShare}>Share system</button></footer>
    </DialogShell>
  );
}

export function DeleteSystemDialog({ system, inboundNames, onDelete, onCancel }: { system: SystemRecord; inboundNames: string[]; onDelete: () => void; onCancel: () => void }) {
  return (
    <DialogShell title={`Delete ${system.name}?`} onCancel={onCancel}>
      <div className={styles.dialogBody}>
        <p>This removes the system from the current project.</p>
        {inboundNames.length ? <div className={styles.warningBox}><strong>References will become invalid</strong><span>{inboundNames.join(', ')} {inboundNames.length === 1 ? 'references' : 'reference'} this system. Their links will be removed.</span></div> : null}
      </div>
      <footer className={styles.dialogFooter}><button type="button" className={styles.secondaryButton} onClick={onCancel}>Cancel</button><button type="button" className={styles.dangerButton} onClick={onDelete}>Delete system</button></footer>
    </DialogShell>
  );
}
