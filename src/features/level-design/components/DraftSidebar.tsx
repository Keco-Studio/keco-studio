'use client';

import { useState } from 'react';
import type { LevelDesignDraft, LevelDesignProject } from '../services/levelDesignService';
import styles from '../LevelDesignWorkspace.module.css';

type Props = {
  projects: LevelDesignProject[];
  projectId: string;
  drafts: LevelDesignDraft[];
  activeDraftId: string;
  readOnly: boolean;
  onProjectChange: (id: string) => void;
  onSelectDraft: (id: string) => void;
  onCreateDraft: (name: string) => void;
  onRenameDraft: (draft: LevelDesignDraft) => void;
  onDeleteDraft: (draft: LevelDesignDraft) => void;
};

export function DraftSidebar(props: Props) {
  const [name, setName] = useState('');
  const create = () => {
    const value = name.trim();
    if (!value) return;
    props.onCreateDraft(value);
    setName('');
  };
  return (
    <aside className={styles.sidebar} aria-label="Level design drafts">
      <div className={styles.identity}><span className={styles.identityMark}>LD</span><span className={styles.identityRule} /></div>
      <h1>Level Design</h1><p>Project blockouts</p>
      <label className={styles.fieldLabel}>Project
        <select aria-label="Project" value={props.projectId} onChange={(event) => props.onProjectChange(event.target.value)}>
          {props.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
      </label>
      <div className={styles.createDraftRow}>
        <input aria-label="New draft name" placeholder="New draft" value={name} maxLength={160} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') create(); }} disabled={props.readOnly || !props.projectId} />
        <button type="button" aria-label="Create level draft" onClick={create} disabled={props.readOnly || !props.projectId || !name.trim()}>+</button>
      </div>
      <div className={styles.draftList}>
        {props.drafts.map((draft) => (
          <div key={draft.id} className={`${styles.draftRow} ${draft.id === props.activeDraftId ? styles.draftRowActive : ''}`}>
            <button type="button" className={styles.draftName} onClick={() => props.onSelectDraft(draft.id)}>{draft.name}</button>
            <button type="button" aria-label={`Rename ${draft.name}`} onClick={() => props.onRenameDraft(draft)} disabled={props.readOnly}>✎</button>
            <button type="button" aria-label={`Delete ${draft.name}`} onClick={() => props.onDeleteDraft(draft)} disabled={props.readOnly}>×</button>
          </div>
        ))}
      </div>
    </aside>
  );
}
