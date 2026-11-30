'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSidebarFoldersLibraries } from '@/components/layout/hooks/useSidebarFoldersLibraries';
import styles from './StoryboardEditor.module.css';

export function ScriptSourcePicker({
  projectId,
  currentSourceId,
  busy,
  onPreview,
}: {
  projectId: string;
  currentSourceId: string | null;
  busy: boolean;
  onPreview: (scriptLibraryId: string) => void;
}) {
  const { libraries, isLoading } = useSidebarFoldersLibraries(projectId);
  const scripts = useMemo(
    () => libraries.filter((library) => library.document_export_type === 'script'),
    [libraries],
  );
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(currentSourceId ?? '');

  useEffect(() => {
    if (scripts.some((script) => script.id === selectedId)) return;
    setSelectedId(
      scripts.find((script) => script.id === currentSourceId)?.id
      ?? scripts[0]?.id
      ?? '',
    );
  }, [currentSourceId, scripts, selectedId]);

  return (
    <div className={styles.sourcePicker}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        Choose Script source
      </button>
      {open ? (
        <div className={styles.sourcePopover}>
          <label>
            Saved Script
            <select
              aria-label="Saved Script"
              value={selectedId}
              disabled={isLoading || busy || scripts.length === 0}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              {scripts.length === 0 ? <option value="">No saved Scripts</option> : null}
              {scripts.map((script) => <option key={script.id} value={script.id}>{script.name}</option>)}
            </select>
          </label>
          <button
            type="button"
            disabled={!selectedId || busy}
            onClick={() => onPreview(selectedId)}
          >
            {busy ? 'Checking…' : selectedId === currentSourceId ? 'Update from Script' : 'Import saved Script'}
          </button>
          <small>Only saved Script files in this project are available.</small>
        </div>
      ) : null}
    </div>
  );
}
