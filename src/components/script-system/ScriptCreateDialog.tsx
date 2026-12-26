'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useSupabase } from '@/lib/SupabaseContext';
import { useSidebarDocuments } from '@/components/layout/hooks/useSidebarDocuments';
import { getDocument } from '@/lib/services/documentService';
import { queryKeys } from '@/lib/utils/queryKeys';
import {
  createScriptWorkspace,
  readScriptSourceFile,
  summarizeScriptSource,
  type ScriptCreationMode,
  type ScriptCreationResult,
} from '@/lib/script-system/scriptCreation';
import { SCRIPT_CREATION_TEMPLATES } from '@/lib/script-system/scriptCreationTemplates';
import styles from './ScriptCreateDialog.module.css';

type ScriptCreateDialogProps = {
  open: boolean;
  projectId: string;
  onClose: () => void;
  onCreated?: (result: ScriptCreationResult) => void;
};

const MODES: Array<{ mode: ScriptCreationMode; label: string }> = [
  { mode: 'blank', label: 'Blank' },
  { mode: 'template', label: 'Template' },
  { mode: 'agent', label: 'Agent' },
  { mode: 'import', label: 'Import' },
];

function progressLabel(mode: ScriptCreationMode) {
  if (mode === 'agent') return 'Agent is creating your Script…';
  if (mode === 'import') return 'Converting and creating your Script…';
  return 'Creating your Script…';
}

function submitLabel(mode: ScriptCreationMode) {
  if (mode === 'template') return 'Create from template';
  if (mode === 'agent') return 'Let Agent create';
  if (mode === 'import') return 'Convert and create';
  return 'Create';
}

export function ScriptCreateDialog({
  open,
  projectId,
  onClose,
  onCreated,
}: ScriptCreateDialogProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const supabase = useSupabase();
  const { documents, isLoading: documentsLoading } = useSidebarDocuments(projectId);
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<ScriptCreationMode>('blank');
  const [name, setName] = useState('Untitled script');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null);
  const [sourceText, setSourceText] = useState('');
  const [fileName, setFileName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const sourceRef = useRef<HTMLTextAreaElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    return () => previousFocusRef.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    setMode('blank');
    setName('Untitled script');
    setSelectedTemplateId(null);
    setPrompt('');
    setSelectedDocumentId(null);
    setSourceText('');
    setFileName('');
    setSubmitting(false);
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape' && !submitting) {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
      ) ?? [])].filter((element) => element.getAttribute('aria-hidden') !== 'true');
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose, open, submitting]);

  useEffect(() => {
    if (!open || submitting) return;
    const frame = requestAnimationFrame(() => {
      if (mode === 'agent') promptRef.current?.focus();
      else if (mode === 'import') sourceRef.current?.focus();
      else if (mode === 'blank') {
        nameRef.current?.focus();
        nameRef.current?.select();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [mode, open, submitting]);

  const selectedTemplate = useMemo(
    () => SCRIPT_CREATION_TEMPLATES.find((template) => template.id === selectedTemplateId) ?? null,
    [selectedTemplateId]
  );
  const summary = useMemo(() => summarizeScriptSource(sourceText), [sourceText]);
  const valid = Boolean(name.trim()) && (
    mode === 'blank'
    || (mode === 'template' && selectedTemplate)
    || (mode === 'agent' && prompt.trim())
    || (mode === 'import' && (selectedDocumentId || sourceText.trim()))
  );

  if (!open || !mounted) return null;

  const changeMode = (nextMode: ScriptCreationMode) => {
    if (submitting) return;
    setMode(nextMode);
    setError(null);
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const offset = event.key === 'ArrowRight' ? 1 : -1;
    const next = (index + offset + MODES.length) % MODES.length;
    changeMode(MODES[next].mode);
    const tabs = dialogRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs?.[next]?.focus();
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const text = await readScriptSourceFile(file);
      setSourceText(text);
      setFileName(file.name);
      setSelectedDocumentId(null);
      if (name === 'Untitled script') {
        setName(file.name.replace(/\.(txt|md)$/i, '').slice(0, 120) || name);
      }
    } catch (fileError) {
      setError(fileError instanceof Error ? fileError.message : 'Failed to read file');
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      let result: ScriptCreationResult;
      if (mode === 'blank') {
        result = await createScriptWorkspace({ mode, projectId, name: name.trim() });
      } else if (mode === 'template') {
        result = await createScriptWorkspace({
          mode,
          projectId,
          name: name.trim(),
          templateId: selectedTemplate!.id,
        });
      } else if (mode === 'agent') {
        result = await createScriptWorkspace({
          mode,
          projectId,
          name: name.trim(),
          prompt: prompt.trim(),
        });
      } else {
        const importedText = selectedDocumentId
          ? (await getDocument(supabase, selectedDocumentId)).content
          : sourceText;
        result = await createScriptWorkspace({
          mode,
          projectId,
          name: name.trim(),
          sourceText: importedText,
        });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['script-workspace', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['folders-libraries', projectId] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.documents(projectId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.library(result.libraryId) }),
      ]);
      onCreated?.(result);
      onClose();
      router.push(`/script-system/${projectId}/script/${result.libraryId}`);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Failed to create Script');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className={styles.backdrop}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="script-create-title"
      >
        <header className={styles.header}>
          <div>
            <h2 id="script-create-title">New Script</h2>
            <p>Choose how to start.</p>
          </div>
          <button type="button" className={styles.close} aria-label="Close" onClick={onClose} disabled={submitting}>×</button>
        </header>

        <form onSubmit={handleSubmit} className={styles.form}>
          <div className={styles.modeTabs} role="tablist" aria-label="Script creation mode">
            {MODES.map((item, index) => (
              <button
                key={item.mode}
                type="button"
                role="tab"
                aria-selected={mode === item.mode}
                tabIndex={mode === item.mode ? 0 : -1}
                className={mode === item.mode ? styles.modeTabActive : styles.modeTab}
                onClick={() => changeMode(item.mode)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className={styles.body}>
            {mode === 'blank' ? (
              <section className={styles.intro}>
                <strong>Blank Script</strong>
                <p>Write dialogue and branches from scratch.</p>
              </section>
            ) : null}

            {mode === 'template' ? (
              <section aria-labelledby="script-template-heading">
                <div className={styles.sectionHeading}>
                  <strong id="script-template-heading">Choose a template</strong>
                  <span>Templates provide structure. Everything stays editable.</span>
                </div>
                <div className={styles.choiceList}>
                  {SCRIPT_CREATION_TEMPLATES.map((template) => {
                    const selected = template.id === selectedTemplateId;
                    return (
                      <button
                        key={template.id}
                        type="button"
                        aria-pressed={selected}
                        className={selected ? styles.choiceActive : styles.choice}
                        onClick={() => {
                          setSelectedTemplateId(template.id);
                          if (name === 'Untitled script') setName(template.name);
                        }}
                      >
                        <span><b>{template.name}</b><small>{template.description}</small></span>
                        <i aria-hidden>{selected ? '✓' : ''}</i>
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {mode === 'agent' ? (
              <label className={styles.field}>
                <span>Describe the script</span>
                <textarea
                  ref={promptRef}
                  aria-label="Describe the script"
                  rows={4}
                  maxLength={4000}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  placeholder="The hero meets an old fisherman at the pier who needs help finding his boat"
                  disabled={submitting}
                />
                <small>{prompt.length} / 4000</small>
              </label>
            ) : null}

            {mode === 'import' ? (
              <section className={styles.importSection}>
                <div className={styles.sectionHeading}>
                  <strong>From Library</strong>
                  <span>Select a project document, or paste your own text below.</span>
                </div>
                <div className={styles.documentList} role="listbox" aria-label="Library documents">
                  {documentsLoading ? <p>Loading documents…</p> : documents.length === 0 ? (
                    <p>No documents yet. Paste text instead.</p>
                  ) : documents.map((document) => (
                    <button
                      key={document.id}
                      type="button"
                      role="option"
                      aria-selected={selectedDocumentId === document.id}
                      className={selectedDocumentId === document.id ? styles.documentActive : styles.document}
                      onClick={() => {
                        setSelectedDocumentId(document.id);
                        setSourceText('');
                        setFileName('');
                        if (name === 'Untitled script') setName(document.name);
                      }}
                    >
                      <span>{document.name}</span>
                      <i aria-hidden>{selectedDocumentId === document.id ? '✓' : ''}</i>
                    </button>
                  ))}
                </div>
                <div className={styles.or}><span>or choose a file, or paste</span></div>
                <label className={styles.fileButton}>
                  <span>{fileName || 'Choose .txt or .md file'}</span>
                  <input
                    type="file"
                    accept=".txt,.md,text/plain,text/markdown"
                    aria-label="Choose .txt or .md file"
                    onChange={(event) => void handleFile(event.target.files?.[0])}
                    disabled={submitting}
                  />
                </label>
                <label className={styles.field}>
                  <span>Paste script text</span>
                  <textarea
                    ref={sourceRef}
                    aria-label="Paste script text"
                    rows={6}
                    value={sourceText}
                    onChange={(event) => {
                      setSourceText(event.target.value);
                      setSelectedDocumentId(null);
                      if (fileName && event.target.value !== sourceText) setFileName('');
                    }}
                    placeholder={'Mom: Don’t forget your running shoes!\nSomething rustles in the grass.'}
                    disabled={submitting}
                  />
                </label>
                {sourceText.trim() ? (
                  <p className={styles.summary} aria-live="polite">
                    {summary.dialogueLines} dialogue {summary.dialogueLines === 1 ? 'line' : 'lines'} · {summary.narrationLines} narration {summary.narrationLines === 1 ? 'line' : 'lines'}
                  </p>
                ) : null}
              </section>
            ) : null}

            <label className={styles.field}>
              <span>Script name</span>
              <input
                ref={nameRef}
                value={name}
                maxLength={120}
                onChange={(event) => setName(event.target.value)}
                disabled={submitting}
              />
            </label>
          </div>

          <footer className={styles.footer}>
            <div className={styles.feedback}>
              {error ? <p role="alert">{error}</p> : null}
              {submitting ? <p role="status">{progressLabel(mode)}</p> : null}
            </div>
            <button type="button" className={styles.cancel} onClick={onClose} disabled={submitting}>Cancel</button>
            <button type="submit" className={styles.primary} disabled={!valid || submitting}>
              {submitting ? 'Creating…' : submitLabel(mode)}
            </button>
          </footer>
        </form>
      </div>
    </div>,
    document.body
  );
}
