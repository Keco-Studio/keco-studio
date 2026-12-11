'use client';

import { useEffect, useMemo, useState } from 'react';
import { parseStoryboardContent, type StoryboardContent } from '@/lib/storyboard-system/schema';
import type { StoryboardTemplateRow } from '@/lib/storyboard-system/templateService';
import styles from './StoryboardEditor.module.css';

export function TemplateControls({
  projectId,
  content,
  hasUnsavedChanges,
  onLoad,
  onMessage,
}: {
  projectId: string;
  content: StoryboardContent;
  hasUnsavedChanges: boolean;
  onLoad: (content: StoryboardContent) => void;
  onMessage: (message: string) => void;
}) {
  const [templates, setTemplates] = useState<StoryboardTemplateRow[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [name, setName] = useState(content.name);
  const [busy, setBusy] = useState(false);
  const [confirmLoad, setConfirmLoad] = useState(false);
  const [conflict, setConflict] = useState<StoryboardTemplateRow | null>(null);
  const selected = useMemo(
    () => templates.find((template) => template.id === selectedId) ?? null,
    [selectedId, templates],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch(`/api/storyboard-templates?projectId=${projectId}`);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load templates');
        if (!active) return;
        const next = result.templates as StoryboardTemplateRow[];
        setTemplates(next);
        setSelectedId((current) => current || next[0]?.id || '');
      } catch (error) {
        if (active) onMessage(error instanceof Error ? error.message : 'Could not load templates');
      }
    })();
    return () => { active = false; };
  }, [onMessage, projectId]);

  const loadSelected = () => {
    if (!selected) return;
    onLoad(parseStoryboardContent(selected.content));
    setConfirmLoad(false);
    onMessage(`Loaded template “${selected.name}”.`);
  };

  const requestLoad = () => {
    if (!selected) return;
    if (hasUnsavedChanges) setConfirmLoad(true);
    else loadSelected();
  };

  const save = async (overwrite?: StoryboardTemplateRow) => {
    const trimmedName = name.trim();
    if (!trimmedName || busy) return;
    setBusy(true);
    try {
      const response = await fetch(
        overwrite ? `/api/storyboard-templates/${overwrite.id}` : '/api/storyboard-templates',
        {
          method: overwrite ? 'PATCH' : 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(overwrite
            ? { name: trimmedName, content }
            : { projectId, name: trimmedName, content }),
        },
      );
      const result = await response.json();
      if (response.status === 409) {
        setConflict(templates.find((template) => template.name.toLocaleLowerCase() === trimmedName.toLocaleLowerCase()) ?? selected);
        return;
      }
      if (!response.ok) throw new Error(result.error || 'Could not save template');
      const saved = result.template as StoryboardTemplateRow;
      setTemplates((current) => [saved, ...current.filter((template) => template.id !== saved.id)]);
      setSelectedId(saved.id);
      setConflict(null);
      onMessage(`Saved template “${saved.name}”.`);
    } catch (error) {
      onMessage(error instanceof Error ? error.message : 'Could not save template');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.templateControls} aria-label="Shot templates">
      <div className={styles.templateFields}>
        <label>
          Shot template
          <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
            {templates.length === 0 ? <option value="">No saved templates</option> : null}
            {templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
          </select>
        </label>
        <button type="button" disabled={!selected || busy} onClick={requestLoad}>Load template</button>
        <label>
          Template name
          <input maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <button type="button" disabled={!name.trim() || busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save template'}
        </button>
      </div>

      {confirmLoad ? (
        <div className={styles.inlineConfirm} role="dialog" aria-modal="true" aria-label="Replace current shots?">
          <p>Loading this template replaces the current shot sequence. Your previous state remains available through Undo.</p>
          <div className={styles.footerActions}>
            <button type="button" onClick={() => setConfirmLoad(false)}>Cancel</button>
            <button type="button" onClick={loadSelected}>Replace shots</button>
          </div>
        </div>
      ) : null}

      {conflict ? (
        <div className={styles.inlineConfirm} role="alertdialog" aria-label="Template name already exists">
          <p>A template named “{conflict.name}” already exists. Rename this template or explicitly overwrite it.</p>
          <div className={styles.footerActions}>
            <button type="button" onClick={() => setConflict(null)}>Use another name</button>
            <button type="button" onClick={() => void save(conflict)}>Overwrite template</button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
