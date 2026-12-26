/** @jest-environment jsdom */

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';

const push = jest.fn();
const invalidateQueries = jest.fn(async (_options?: unknown) => undefined);

jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries }) }));
jest.mock('@/lib/SupabaseContext', () => ({ useSupabase: () => ({}) }));
jest.mock('@/components/layout/hooks/useSidebarDocuments', () => ({
  useSidebarDocuments: () => ({
    documents: [
      { id: 'document-source', name: 'Quest notes' },
      { id: 'document-other', name: 'World notes' },
    ],
    isLoading: false,
  }),
}));
jest.mock('@/lib/services/documentService', () => ({ getDocument: jest.fn() }));
jest.mock('./ScriptCreateDialog.module.css', () => ({
  backdrop: 'backdrop',
  dialog: 'dialog',
  form: 'form',
  body: 'body',
  footer: 'footer',
}));
jest.mock('@/lib/script-system/scriptCreation', () => {
  const actual = jest.requireActual('@/lib/script-system/scriptCreation') as object;
  return { ...actual, createScriptWorkspace: jest.fn() };
});

import { getDocument } from '@/lib/services/documentService';
import { createScriptWorkspace } from '@/lib/script-system/scriptCreation';
import { ScriptCreateDialog } from './ScriptCreateDialog';

const projectId = '22222222-2222-4222-8222-222222222222';

describe('ScriptCreateDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(createScriptWorkspace).mockResolvedValue({ documentId: 'document-new', libraryId: 'library-new' });
    jest.mocked(getDocument).mockResolvedValue({ content: 'Guide: Library hello' } as never);
  });

  it('validates the name, shows progress, invalidates queries, and opens the returned Dialogue URL', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    const onCreated = jest.fn();
    let finishCreation!: (value: { documentId: string; libraryId: string }) => void;
    jest.mocked(createScriptWorkspace).mockImplementationOnce(() => new Promise((resolve) => {
      finishCreation = resolve;
    }));
    render(<ScriptCreateDialog open projectId={projectId} onClose={onClose} onCreated={onCreated} />);

    const name = screen.getByLabelText('Script name');
    await user.clear(name);
    expect((screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(name, 'Harbor scene');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    expect(screen.getByRole('status').textContent).toContain('Creating');
    finishCreation({ documentId: 'document-new', libraryId: 'library-new' });
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/script-system/${projectId}/script/library-new`));
    expect(createScriptWorkspace).toHaveBeenCalledWith({ mode: 'blank', projectId, name: 'Harbor scene' });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['script-workspace', projectId] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['folders-libraries', projectId] });
    expect(onCreated).toHaveBeenCalledWith({ documentId: 'document-new', libraryId: 'library-new' });
    expect(onClose).toHaveBeenCalled();
  });

  it('submits only the selected template identity', async () => {
    const user = userEvent.setup();
    render(<ScriptCreateDialog open projectId={projectId} onClose={jest.fn()} />);

    await user.click(screen.getByRole('tab', { name: 'Template' }));
    expect((screen.getByRole('button', { name: 'Create from template' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: /Dialogue scene/ }));
    await user.click(screen.getByRole('button', { name: 'Create from template' }));

    await waitFor(() => expect(createScriptWorkspace).toHaveBeenCalledWith({
      mode: 'template',
      projectId,
      name: 'Dialogue scene',
      templateId: 'dialogue',
    }));
  });

  it('requires an Agent description and submits it without local generation', async () => {
    const user = userEvent.setup();
    render(<ScriptCreateDialog open projectId={projectId} onClose={jest.fn()} />);

    await user.click(screen.getByRole('tab', { name: 'Agent' }));
    expect((screen.getByRole('button', { name: 'Let Agent create' }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByLabelText('Describe the script'), 'A ferryman offers a dangerous shortcut.');
    await user.click(screen.getByRole('button', { name: 'Let Agent create' }));

    await waitFor(() => expect(createScriptWorkspace).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'agent',
      prompt: 'A ferryman offers a dangerous shortcut.',
    })));
  });

  it('selects a Library document or pasted text and reports a content summary', async () => {
    const user = userEvent.setup();
    render(<ScriptCreateDialog open projectId={projectId} onClose={jest.fn()} />);
    await user.click(screen.getByRole('tab', { name: 'Import' }));

    await user.click(screen.getByRole('option', { name: 'Quest notes' }));
    await user.click(screen.getByRole('button', { name: 'Convert and create' }));
    await waitFor(() => expect(createScriptWorkspace).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'import',
      sourceText: 'Guide: Library hello',
    })));

    jest.mocked(createScriptWorkspace).mockClear();
    fireEvent.change(screen.getByLabelText('Paste script text'), {
      target: { value: 'Guide: Welcome\nThe gate opens.\nHero: Ready' },
    });
    expect(screen.getByText('2 dialogue lines · 1 narration line')).not.toBeNull();
    expect(screen.getByRole('option', { name: 'Quest notes' }).getAttribute('aria-selected')).toBe('false');
  });

  it('reads .txt and .md files and preserves the source after a failed retry', async () => {
    const user = userEvent.setup();
    jest.mocked(createScriptWorkspace).mockRejectedValueOnce(new Error('Conversion failed'));
    render(<ScriptCreateDialog open projectId={projectId} onClose={jest.fn()} />);
    await user.click(screen.getByRole('tab', { name: 'Import' }));

    const file = new File(['Guide: From file'], 'scene.md', { type: 'text/markdown' });
    Object.defineProperty(file, 'text', { value: jest.fn(async () => 'Guide: From file') });
    await user.upload(screen.getByLabelText('Choose .txt or .md file'), file);

    expect((screen.getByLabelText('Paste script text') as HTMLTextAreaElement).value).toBe('Guide: From file');
    expect(screen.getByText('1 dialogue line · 0 narration lines')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Convert and create' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Conversion failed');
    expect((screen.getByLabelText('Paste script text') as HTMLTextAreaElement).value).toBe('Guide: From file');
    expect(screen.getByText('scene.md')).not.toBeNull();
  });

  it('keeps the footer reachable by scrolling only the body on a short mobile viewport', () => {
    Object.defineProperties(window, {
      innerWidth: { configurable: true, value: 375 },
      innerHeight: { configurable: true, value: 320 },
    });
    const style = document.createElement('style');
    style.textContent = readFileSync(
      'src/components/script-system/ScriptCreateDialog.module.css',
      'utf8'
    );
    document.head.append(style);

    try {
      render(<ScriptCreateDialog open projectId={projectId} onClose={jest.fn()} />);
      const dialog = screen.getByRole('dialog');
      const form = dialog.querySelector('form')!;
      const footer = dialog.querySelector('footer')!;
      const nameField = screen.getByLabelText('Script name').closest('label')!;
      const scrollBody = nameField.parentElement!;

      const dialogStyle = window.getComputedStyle(dialog);
      const formStyle = window.getComputedStyle(form);
      const bodyStyle = window.getComputedStyle(scrollBody);

      expect({
        display: dialogStyle.display,
        flexDirection: dialogStyle.flexDirection,
        overflow: dialogStyle.overflow,
      }).toEqual({
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      });
      expect({
        flexGrow: formStyle.flexGrow,
        minHeight: formStyle.minHeight,
        overflow: formStyle.overflow,
      }).toEqual({
        flexGrow: '1',
        minHeight: '0',
        overflow: 'hidden',
      });
      expect({
        flexGrow: bodyStyle.flexGrow,
        minHeight: bodyStyle.minHeight,
        overflowY: bodyStyle.overflowY,
      }).toEqual({
        flexGrow: '1',
        minHeight: '0',
        overflowY: 'auto',
      });
      expect(scrollBody.contains(footer)).toBe(false);
    } finally {
      style.remove();
    }
  });
});
