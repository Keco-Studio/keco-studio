/** @jest-environment jsdom */

import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

jest.mock('@/components/layout/hooks/useSidebarFoldersLibraries', () => ({
  useSidebarFoldersLibraries: () => ({
    isLoading: false,
    libraries: [
      { id: '33333333-3333-4333-8333-333333333333', name: 'Opening Script', document_export_type: 'script' },
      { id: '55555555-5555-4555-8555-555555555555', name: 'Unvalidated source document', document_export_type: null },
      { id: '66666666-6666-4666-8666-666666666666', name: 'Characters table', document_export_type: 'table' },
    ],
  }),
}));
jest.mock('./TemplateControls', () => ({
  TemplateControls: () => null,
}));

import { StoryboardEditor } from './StoryboardEditor';

const row = {
  id: '11111111-1111-4111-8111-111111111111',
  project_id: '22222222-2222-4222-8222-222222222222',
  folder_id: null,
  name: 'Door scene',
  source_script_library_id: '33333333-3333-4333-8333-333333333333',
  source_version: 'v1',
  source_fingerprint: 'v1',
  revision: 2,
  created_by: '44444444-4444-4444-8444-444444444444',
  created_at: '2026-11-30T00:00:00.000Z',
  updated_at: '2026-11-30T00:00:00.000Z',
  content: {
    version: 1 as const,
    name: 'Door scene',
    directorNotes: '',
    source: {
      libraryId: '33333333-3333-4333-8333-333333333333',
      dialogueVersion: 'v1',
      flowVersion: 'v1',
      fingerprint: 'v1',
    },
    dialogue: [
      { sourceRowId: 'a', speaker: 'Narrator', text: 'Someone knocks.' },
      { sourceRowId: 'b', speaker: 'Visitor', text: 'A letter for you.' },
    ],
    characters: [{ id: 'visitor', name: 'Visitor', appearance: 'Blue raincoat' }],
    shots: [
      {
        id: 'a', sourceRowId: 'a', scene: 'Hall', speaker: 'Narrator', dialogue: 'Someone knocks.',
        durationSeconds: 3, cameraMovement: 'static' as const, effects: [],
        branches: [{ choiceText: 'Open', targetShotId: 'b' }],
      },
      {
        id: 'b', sourceRowId: 'b', scene: 'Door', speaker: 'Visitor', dialogue: 'A letter for you.',
        durationSeconds: 3, cameraMovement: 'push-in' as const, effects: [], branches: [],
      },
    ],
  },
};

function renderEditor(content = row.content) {
  return render(<StoryboardEditor initialStoryboard={JSON.parse(JSON.stringify({ ...row, content }))} userId="user-1" />);
}

describe('Storyboard editor', () => {
  beforeEach(() => {
    window.localStorage.clear();
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes('/export?shotId=')) {
        return {
          ok: true,
          text: async () => '<!doctype html><title>selected shot</title>',
        } as Response;
      }
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (body.action) {
        return { ok: true, json: async () => ({ storyboard: { ...row, revision: 3, content: row.content } }) } as Response;
      }
      return { ok: true, json: async () => ({ storyboard: { ...row, revision: 3, content: body.content ?? row.content } }) } as Response;
    }) as jest.Mock;
  });

  it('offers only saved Script libraries as explicit import sources', () => {
    renderEditor();

    fireEvent.click(screen.getByRole('button', { name: 'Choose Script source' }));
    expect(screen.getByRole('option', { name: 'Opening Script' })).toBeTruthy();
    expect(screen.queryByText('Unvalidated source document')).toBeNull();
    expect(screen.queryByText('Characters table')).toBeNull();
  });

  it('does not revision-save unchanged content during Strict Mode mount replay', () => {
    jest.useFakeTimers();
    render(<React.StrictMode><StoryboardEditor
      initialStoryboard={JSON.parse(JSON.stringify(row))}
      userId="user-1"
    /></React.StrictMode>);

    act(() => { jest.advanceTimersByTime(1_000); });
    expect(global.fetch).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('has exactly three tabs and saves a recovery draft before switching', () => {
    renderEditor();

    expect(screen.getAllByRole('tab')).toHaveLength(3);
    expect(screen.getByRole('tab', { name: 'Dialogue' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Someone knocks.')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Characters' }));
    expect(screen.getByRole('tab', { name: 'Characters' }).getAttribute('aria-selected')).toBe('true');
    const draft = JSON.parse(window.localStorage.getItem(
      'keco.storyboard.draft.v1:user-1:11111111-1111-4111-8111-111111111111',
    ) ?? 'null');
    expect(draft).toMatchObject({ storyboardId: row.id, baseRevision: 2 });
  });

  it('shows missing character references and sends generation by file identity', async () => {
    renderEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'Characters' }));

    expect(screen.getByRole('button', { name: 'Generate missing references (1)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Generate reference for Visitor' }));

    await waitFor(() => {
      const call = (global.fetch as jest.Mock).mock.calls.find(([url]) =>
        url === `/api/storyboards/${row.id}/generate`);
      expect(call?.[1]?.method).toBe('POST');
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        action: 'character-reference',
        revision: 2,
        characterId: 'visitor',
      });
    });
  });

  it('renders a generated character reference from the authenticated media endpoint', () => {
    renderEditor({
      ...row.content,
      characters: [{
        ...row.content.characters[0],
        reference: {
          path: 'private/reference.png',
          mimeType: 'image/png' as const,
          width: 48,
          height: 80,
        },
      }],
    } as never);
    fireEvent.click(screen.getByRole('tab', { name: 'Characters' }));

    expect(screen.getByRole('img', { name: 'Visitor reference' }).getAttribute('src')).toBe(
      `/api/storyboards/${row.id}/export?characterId=visitor&revision=2`,
    );
  });

  it('generates a reference from the attached character panel and persists the returned asset', async () => {
    const generatedContent = {
      ...row.content,
      characters: [{
        ...row.content.characters[0],
        reference: {
          path: 'private/generated-visitor.png',
          mimeType: 'image/png' as const,
          width: 48,
          height: 80,
        },
      }],
    };
    (global.fetch as jest.Mock).mockImplementation(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (String(url).endsWith('/generate')) {
        return {
          ok: true,
          json: async () => ({ storyboard: { ...row, revision: 3, content: generatedContent } }),
        } as Response;
      }
      return { ok: true, json: async () => ({ storyboard: { ...row, revision: 3, content: body.content ?? row.content } }) } as Response;
    });
    renderEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'Characters' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }));
    const panel = screen.getByRole('dialog', { name: 'Visitor profile' });

    fireEvent.click(within(panel).getByRole('button', { name: 'Generate reference for Visitor' }));

    await waitFor(() => expect(screen.getAllByRole('img', { name: 'Visitor reference' }).length).toBeGreaterThan(0));
    const draft = window.localStorage.getItem(
      'keco.storyboard.draft.v1:user-1:11111111-1111-4111-8111-111111111111',
    );
    expect(draft).toContain('private/generated-visitor.png');
    const generateCall = (global.fetch as jest.Mock).mock.calls.find(([url]) => String(url).endsWith('/generate'));
    expect(JSON.parse(String(generateCall?.[1]?.body))).toEqual({
      action: 'character-reference',
      revision: 2,
      characterId: 'visitor',
    });
  });

  it('shows character generation errors beside the Generate controls and clears busy state', async () => {
    (global.fetch as jest.Mock).mockImplementation(async (url: string) => {
      if (String(url).endsWith('/generate')) {
        return {
          ok: false,
          json: async () => ({ error: 'Storyboard generation failed. The previous file was preserved.' }),
        } as Response;
      }
      return { ok: true, json: async () => ({ storyboard: row }) } as Response;
    });
    renderEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'Characters' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generate reference for Visitor' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Storyboard generation failed. The previous file was preserved.',
    );
    expect(screen.getByRole('button', { name: 'Generate reference for Visitor' }).textContent).toBe('Generate reference');
  });

  it('automatically brings parsed dialogue speakers into Characters for older Storyboards', () => {
    renderEditor({ ...row.content, characters: [] });
    fireEvent.click(screen.getByRole('tab', { name: 'Characters' }));

    expect(screen.getByRole('heading', { name: 'Visitor' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Narrator' })).toBeNull();
    expect(screen.getByText(/brought in automatically from the parsed Script/)).toBeTruthy();
  });

  it('removes manual shot camera controls and warns only when preview needs missing character art', async () => {
    renderEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'Shot Script' }));
    await screen.findByTitle('Current shot preview');

    expect(screen.queryByText('Camera movement')).toBeNull();
    expect(screen.queryByText('Duration (seconds)')).toBeNull();
    expect(screen.queryByText('Animation effects')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Generate shots with AI' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Quick preview' }));
    expect(screen.getByRole('alertdialog', { name: 'Character artwork needed' })).toBeTruthy();
    expect(screen.getByText(/1 character reference is missing/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Continue anyway' }));
    expect(await screen.findByRole('dialog', { name: 'Storyboard preview' })).toBeTruthy();
  });

  it('warns before generating shot artwork when character art is missing', async () => {
    renderEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'Shot Script' }));
    await screen.findByTitle('Current shot preview');
    fireEvent.click(screen.getByRole('button', { name: 'Generate artwork' }));

    expect(screen.getByRole('alertdialog', { name: 'Character artwork needed' })).toBeTruthy();
    expect((global.fetch as jest.Mock).mock.calls.some(([url]) =>
      url === `/api/storyboards/${row.id}/generate`)).toBe(false);
  });

  it('presents profile save as the primary action and cancel as the secondary action', () => {
    renderEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'Characters' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }));

    expect(screen.getByRole('button', { name: 'Save profile' }).getAttribute('data-variant')).toBe('primary');
    expect(screen.getByRole('button', { name: 'Cancel' }).getAttribute('data-variant')).toBe('secondary');
  });

  it('edits a shot and supports undo and redo without exposing camera configuration', async () => {
    renderEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'Shot Script' }));

    const dialogue = screen.getByLabelText('Dialogue') as HTMLTextAreaElement;
    fireEvent.change(dialogue, { target: { value: 'A louder knock.' } });
    expect(dialogue.value).toBe('A louder knock.');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect((screen.getByLabelText('Dialogue') as HTMLTextAreaElement).value).toBe('Someone knocks.');
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect((screen.getByLabelText('Dialogue') as HTMLTextAreaElement).value).toBe('A louder knock.');
    await screen.findByTitle('Current shot preview');
  });

  it('opens full preview as an overlay and closes back to editing', async () => {
    renderEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Full preview' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue anyway' }));

    const dialog = await screen.findByRole('dialog', { name: 'Storyboard preview' });
    expect(within(dialog).getByTitle('Playable Storyboard')).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close preview' }));
    expect(screen.queryByRole('dialog', { name: 'Storyboard preview' })).toBeNull();
  });

  it('renders the selected shot as an inline playable HTML preview and can replay it', async () => {
    renderEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'Shot Script' }));

    expect(screen.getByRole('heading', { name: 'Live shot preview' })).toBeTruthy();
    const frame = await screen.findByTitle('Current shot preview');
    expect(frame.getAttribute('srcdoc')).toContain('<title>selected shot</title>');
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
      `/api/storyboards/${row.id}/export?shotId=a`,
      expect.objectContaining({ cache: 'no-store' }),
    ));

    const firstFrame = frame;
    fireEvent.click(screen.getByRole('button', { name: 'Replay shot preview' }));
    expect(await screen.findByTitle('Current shot preview')).not.toBe(firstFrame);
  });
});
