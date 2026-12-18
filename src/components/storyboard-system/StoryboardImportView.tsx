'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSidebarFoldersLibraries } from '@/components/layout/hooks/useSidebarFoldersLibraries';
import { flowText, type FlowRow } from '@/lib/script-system/flow-editing/model';
import styles from './StoryboardImportView.module.css';

export function StoryboardImportView({ projectId, projectName }: {
  projectId: string;
  projectName: string;
}) {
  const router = useRouter();
  const { libraries, isLoading } = useSidebarFoldersLibraries(projectId);
  const scripts = useMemo(
    () => libraries.filter((library) => library.document_export_type === 'script'),
    [libraries],
  );
  const [scriptId, setScriptId] = useState('');
  const [rows, setRows] = useState<FlowRow[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  const chooseScript = async (nextId: string) => {
    setScriptId(nextId);
    setRows([]);
    setError('');
    if (!nextId) return;
    setLoadingPreview(true);
    try {
      const response = await fetch(`/api/script-flow/${encodeURIComponent(projectId)}/${encodeURIComponent(nextId)}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not preview the saved Script.');
      setRows(result.rows ?? []);
    } catch (previewError) {
      setError(previewError instanceof Error ? previewError.message : 'Could not preview the saved Script.');
    } finally {
      setLoadingPreview(false);
    }
  };

  const importScript = async () => {
    const script = scripts.find((item) => item.id === scriptId);
    if (!script || importing) return;
    setImporting(true);
    setError('');
    try {
      const response = await fetch('/api/storyboards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectId,
          folderId: null,
          name: script.name,
          scriptLibraryId: scriptId,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not import the saved Script.');
      router.push(`/storyboard-system/${projectId}/${result.storyboard.id}`);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Could not import the saved Script.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <main className={styles.root}>
      <header><span>Storyboard · {projectName}</span><h1>Import saved Script</h1><p>Choose a Script, review its dialogue, then create a Storyboard with parsed characters and shots.</p></header>
      <div className={styles.grid}>
        <section className={styles.form} aria-label="Storyboard import form">
          <label>Saved Script<select aria-label="Saved Script" value={scriptId} disabled={isLoading} onChange={(event) => void chooseScript(event.target.value)}><option value="">Choose a saved Script</option>{scripts.map((script) => <option key={script.id} value={script.id}>{script.name}</option>)}</select></label>
          <button type="button" disabled={!scriptId || importing || loadingPreview} onClick={() => void importScript()}>{importing ? 'Importing…' : 'Import Script'}</button>
          {error ? <p role="alert" className={styles.error}>{error}</p> : null}
        </section>
        <section className={styles.preview} aria-label="Saved Script preview">
          <span>SCRIPT PREVIEW</span>
          {loadingPreview ? <p>Loading preview…</p> : rows.length ? rows.map((row) => <article key={row.id}><strong>{flowText(row.values.Name) || 'Narrator'}</strong><p>{flowText(row.values.Content)}</p></article>) : <p>Select a saved Script to preview its dialogue and parsed speakers.</p>}
        </section>
      </div>
    </main>
  );
}
