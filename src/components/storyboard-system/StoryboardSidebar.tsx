'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/contexts/AuthContext';
import { useSidebarProjects } from '@/components/layout/hooks/useSidebarProjects';
import { useSidebarFoldersLibraries } from '@/components/layout/hooks/useSidebarFoldersLibraries';
import { writeStoryboardProjectPreference } from '@/lib/storyboard-system/projectPreference';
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
  const { folders } = useSidebarFoldersLibraries(projectId);
  const [files, setFiles] = useState<BrowserStoryboard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createFolderId, setCreateFolderId] = useState('');
  const [actionFileId, setActionFileId] = useState<string | null>(null);
  const [renamingFileId, setRenamingFileId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteFileId, setDeleteFileId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  const projectName = projects.find((project) => project.id === projectId)?.name ?? 'Project';
  const foldersWithFiles = useMemo(() => [
    { id: null, name: 'Project storyboards', files: files.filter((file) => !file.folder_id) },
    ...folders.map((folder) => ({
      id: folder.id,
      name: folder.name,
      files: files.filter((file) => file.folder_id === folder.id),
    })),
  ].filter((group) => group.files.length > 0 || group.id !== null), [files, folders]);

  const createStoryboard = async () => {
    const name = createName.trim();
    if (!name || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/storyboards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectId,
          folderId: createFolderId || null,
          name,
        }),
      });
      if (!response.ok) throw new Error('Could not create the Storyboard.');
      const result = await response.json() as { storyboard: BrowserStoryboard };
      setFiles((current) => [result.storyboard, ...current]);
      setCreating(false);
      setCreateName('');
      router.push(`/storyboard-system/${projectId}/${result.storyboard.id}`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Could not create the Storyboard.');
    } finally {
      setBusy(false);
    }
  };

  const updateFile = async (
    file: BrowserStoryboard,
    update: { name: string; folderId: string | null },
  ) => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/storyboards/${file.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          revision: file.revision,
          name: update.name,
          folderId: update.folderId,
        }),
      });
      if (!response.ok) throw new Error('Could not update the Storyboard file.');
      const result = await response.json() as { storyboard: BrowserStoryboard };
      setFiles((current) => current.map((item) =>
        item.id === result.storyboard.id ? result.storyboard : item));
      setActionFileId(null);
      setRenamingFileId(null);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update the Storyboard file.');
    } finally {
      setBusy(false);
    }
  };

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

      <label className={styles.projectLabel}>
        <span>Project</span>
        <select
          value={projectId}
          onChange={(event) => {
            const project = projects.find((item) => item.id === event.target.value);
            if (!project) return;
            writeStoryboardProjectPreference({ projectId: project.id, projectName: project.name });
            router.push(`/storyboard-system/${project.id}`);
          }}
        >
          {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
      </label>

      <div className={styles.toolbar}>
        <span title={projectName}>{projectName}</span>
        <button type="button" onClick={() => setCreating(true)} aria-label="New storyboard">＋ New</button>
      </div>

      {creating ? (
        <form className={styles.createForm} onSubmit={(event) => { event.preventDefault(); void createStoryboard(); }}>
          <label>
            <span>Storyboard name</span>
            <input aria-label="Storyboard name" value={createName} autoFocus onChange={(event) => setCreateName(event.target.value)} />
          </label>
          <label>
            <span>Folder</span>
            <select aria-label="Storyboard folder" value={createFolderId} onChange={(event) => setCreateFolderId(event.target.value)}>
              <option value="">Project root</option>
              {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
            </select>
          </label>
          <div className={styles.formActions}>
            <button type="button" onClick={() => setCreating(false)}>Cancel</button>
            <button type="submit" disabled={!createName.trim() || busy} aria-label="Create storyboard">Create</button>
          </div>
        </form>
      ) : null}

      {error ? <div className={styles.error} role="alert">{error}<button type="button" onClick={() => void load()}>Retry</button></div> : null}
      {loading ? <p className={styles.status}>Loading storyboards…</p> : null}

      <nav className={styles.tree} aria-label="Storyboard files">
        {foldersWithFiles.map((group) => (
          <section key={group.id ?? 'root'} className={styles.group} aria-label={group.name}>
            <h2>{group.name}</h2>
            {group.files.length === 0 ? <p className={styles.emptyFolder}>No storyboards</p> : null}
            {group.files.map((file) => (
              <div key={file.id} className={`${styles.file} ${selectedId === file.id ? styles.fileActive : ''}`}>
                {renamingFileId === file.id ? (
                  <form className={styles.renameForm} onSubmit={(event) => {
                    event.preventDefault();
                    const name = renameValue.trim();
                    if (name) void updateFile(file, { name, folderId: file.folder_id });
                  }}>
                    <input aria-label={`Rename ${file.name}`} value={renameValue} autoFocus onChange={(event) => setRenameValue(event.target.value)} />
                    <button type="submit" aria-label="Save name" disabled={!renameValue.trim() || busy}>Save</button>
                  </form>
                ) : (
                  <>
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
                  </>
                )}
                {actionFileId === file.id && renamingFileId !== file.id ? (
                  <div className={styles.fileMenu}>
                    <button type="button" aria-label={`Rename ${file.name}`} onClick={() => { setRenameValue(file.name); setRenamingFileId(file.id); }}>Rename</button>
                    <label>
                      <span>Move</span>
                      <select aria-label={`Move ${file.name}`} value={file.folder_id ?? ''} onChange={(event) => void updateFile(file, { name: file.name, folderId: event.target.value || null })}>
                        <option value="">Project root</option>
                        {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                      </select>
                    </label>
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
          </section>
        ))}
      </nav>
    </aside>
  );
}
