'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/contexts/AuthContext';
import { useSidebarProjects } from '@/components/layout/hooks/useSidebarProjects';
import { writeStoryboardProjectPreference } from '@/lib/storyboard-system/projectPreference';
import importIcon from '@/assets/images/simulator/import.svg';
import styles from './StoryboardSidebar.module.css';

type BrowserStoryboard = {
  id: string;
  project_id: string;
  folder_id: string | null;
  name: string;
  revision: number;
  content: { shots?: unknown[] };
  updated_at: string;
};

export function StoryboardSidebar({ projectId }: { projectId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const { userProfile } = useAuth();
  const { projects } = useSidebarProjects(userProfile?.id);
  const [files, setFiles] = useState<BrowserStoryboard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionFileId, setActionFileId] = useState<string | null>(null);
  const [deleteFileId, setDeleteFileId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/storyboards?projectId=${encodeURIComponent(projectId)}`);
      if (!response.ok) throw new Error('Could not load Storyboard files.');
      const result = await response.json() as { storyboards: BrowserStoryboard[] };
      setFiles(result.storyboards);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load Storyboard files.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedId = useMemo(() => {
    const match = pathname?.match(new RegExp(`^/storyboard-system/${projectId}/([^/]+)`));
    return match?.[1] ?? null;
  }, [pathname, projectId]);
  const onImportRoute = pathname === `/storyboard-system/${projectId}`
    || pathname === `/storyboard-system/${projectId}/`;

  const projectName = projects.find((project) => project.id === projectId)?.name ?? 'Project';

  const deleteFile = async (file: BrowserStoryboard) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/storyboards/${file.id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not delete the Storyboard file.');
      setFiles((current) => current.filter((item) => item.id !== file.id));
      setDeleteFileId(null);
      setActionFileId(null);
      if (selectedId === file.id) router.push(`/storyboard-system/${projectId}`);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete the Storyboard file.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className={styles.sidebar} aria-label="Storyboard workspace">
      <header className={styles.header}>
        <div className={styles.titleLine}>
          <span className={styles.clapper} aria-hidden>▰</span>
          <strong>Storyboard</strong>
        </div>
        <p>Stage dialogue as playable scenes.</p>
      </header>

      <div className={styles.projectWrap}>
        <button type="button" className={styles.projectButton} aria-haspopup="listbox" aria-expanded={projectMenuOpen} onClick={() => setProjectMenuOpen((open) => !open)}>
          <span>{projectName}</span><span aria-hidden>⌄</span>
        </button>
        {projectMenuOpen ? <div className={styles.projectMenu} role="listbox" aria-label="Projects">
          {projects.map((project) => <button key={project.id} type="button" role="option" aria-selected={project.id === projectId} onClick={() => {
            writeStoryboardProjectPreference({ projectId: project.id, projectName: project.name });
            setProjectMenuOpen(false);
            router.push(`/storyboard-system/${project.id}`);
          }}><span>{project.name}</span><span aria-hidden>{project.id === projectId ? '✓' : ''}</span></button>)}
        </div> : null}
      </div>

      <button
        type="button"
        className={`${styles.importButton} ${onImportRoute ? styles.importButtonActive : ''}`}
        aria-current={onImportRoute ? 'page' : undefined}
        onClick={() => router.push(`/storyboard-system/${projectId}`)}
      >
        <span className={styles.importIcon}><Image src={importIcon} alt="" width={18} height={18} aria-hidden="true" /></span>
        <span className={styles.importCopy}><strong>Import</strong></span>
      </button>

      {error ? <div className={styles.error} role="alert">{error}<button type="button" onClick={() => void load()}>Retry</button></div> : null}
      {loading ? <p className={styles.status}>Loading storyboards…</p> : null}

      <nav className={styles.tree} aria-label="Storyboard files">
        {files.map((file) => (
          <div key={file.id} className={`${styles.file} ${selectedId === file.id ? styles.fileActive : ''}`}>
            <button
              type="button"
              className={styles.fileMain}
              aria-label={`Open ${file.name}`}
              onClick={() => router.push(`/storyboard-system/${projectId}/${file.id}`)}
            >
              <span className={styles.frames} aria-hidden><i /><i /><i /></span>
              <span className={styles.fileCopy}>
                <strong>{file.name}</strong>
                <small>{file.content.shots?.length ?? 0} shots</small>
              </span>
            </button>
            <button type="button" className={styles.more} aria-label={`File actions for ${file.name}`} onClick={() => setActionFileId((current) => current === file.id ? null : file.id)}>•••</button>
            {actionFileId === file.id ? (
              <div className={styles.fileMenu}>
                <button type="button" className={styles.danger} aria-label={`Delete ${file.name}`} onClick={() => setDeleteFileId(file.id)}>Delete</button>
              </div>
            ) : null}
            {deleteFileId === file.id ? (
              <div className={styles.confirm} role="alertdialog" aria-label={`Delete ${file.name}`}>
                <span>Delete “{file.name}”?</span>
                <button type="button" onClick={() => setDeleteFileId(null)}>Cancel</button>
                <button type="button" className={styles.danger} aria-label={`Delete ${file.name} permanently`} onClick={() => void deleteFile(file)} disabled={busy}>Delete</button>
              </div>
            ) : null}
          </div>
        ))}
      </nav>
    </aside>
  );
}
