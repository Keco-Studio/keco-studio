/** @jest-environment jsdom */

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { StoryboardRow } from '@/lib/storyboard-system/storyboardService';
import {
  mergeSharedCharactersIntoStoryboard,
  ScriptStoryboardView,
} from './ScriptStoryboardView';

const saveBlob = jest.fn(async (_blob: Blob, _filename: string, _mimeType?: string) => undefined);
jest.mock('@/lib/desktopRuntime', () => ({
  saveBlob: (blob: Blob, filename: string, mimeType?: string) => saveBlob(blob, filename, mimeType),
}));

const board: StoryboardRow = {
  id: '11111111-1111-4111-8111-111111111111',
  project_id: '22222222-2222-4222-8222-222222222222',
  folder_id: null,
  name: 'Rainy Manor board',
  source_script_library_id: '33333333-3333-4333-8333-333333333333',
  source_version: '1',
  source_fingerprint: 'source-v1',
  revision: 4,
  created_by: '44444444-4444-4444-8444-444444444444',
  created_at: '2026-12-25T00:00:00.000Z',
  updated_at: '2026-12-25T00:00:00.000Z',
  content: {
    version: 1,
    name: 'Rainy Manor board',
    directorNotes: 'Keep the mystery quiet.',
    source: {
      libraryId: '33333333-3333-4333-8333-333333333333',
      dialogueVersion: '1', flowVersion: '1', fingerprint: 'source-v1',
    },
    dialogue: [],
    characters: [
      { id: 'lin', name: 'Lin', appearance: 'Blue coat' },
      { id: 'mei', name: 'Mei', appearance: 'Red scarf' },
    ],
    shots: [
      {
        id: 'door', sourceRowId: 'row-1', scene: 'Guest room', speaker: 'Lin',
        dialogue: 'The lock is warm.', durationSeconds: 3, cameraMovement: 'push-in',
        effects: ['fade-in', 'camera-shake'], visibleCharacterIds: ['lin', 'mei'],
        artwork: { path: '/project/storyboards/board/door.png', mimeType: 'image/png' },
        branches: [{ choiceText: 'Open it', targetShotId: 'hall' }],
      },
      {
        id: 'hall', sourceRowId: 'row-2', scene: 'Hallway', speaker: 'Narrator',
        dialogue: 'The lamps go dark.', durationSeconds: 2, cameraMovement: 'static',
        effects: [], branches: [],
      },
    ],
  },
};

const template = {
  id: '55555555-5555-4555-8555-555555555555',
  project_id: board.project_id,
  name: 'Quiet reveal',
  content: { ...board.content, name: 'Quiet reveal' },
};

function response(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => '<!doctype html><title>preview</title>',
    blob: async () => new Blob(['preview'], { type: 'text/html' }),
  } as Response;
}

describe('ScriptStoryboardView', () => {
  let fetchMock: jest.Mock;

  it('merges shared Script cast without replacing Storyboard references', () => {
    const merged = mergeSharedCharactersIntoStoryboard(board.content, [
      { id: 'shared-lin', name: 'Lin', appearance: 'Updated blue coat' },
      { id: 'sol', name: 'Sol', appearance: 'Yellow hat' },
    ]);

    expect(merged.characters).toEqual([
      { id: 'lin', name: 'Lin', appearance: 'Updated blue coat' },
      { id: 'mei', name: 'Mei', appearance: 'Red scarf' },
      { id: 'sol', name: 'Sol', appearance: 'Yellow hat' },
    ]);
  });

  it('links an already generated Script portrait without changing shot character identities', () => {
    const profiles = [{
      id: '66666666-6666-4666-8666-666666666666', name: 'Lin', appearance: 'Blue coat',
      portraitUrl: '/api/script-character-profiles/66666666-6666-4666-8666-666666666666/portrait?assetId=portrait',
    }];
    const merged = mergeSharedCharactersIntoStoryboard(board.content, profiles);

    expect(merged.characters[0]).toMatchObject({ id: 'lin', scriptCharacterId: profiles[0].id });
    expect(merged.shots[0].visibleCharacterIds).toEqual(['lin', 'mei']);
    expect(mergeSharedCharactersIntoStoryboard(merged, profiles)).toBe(merged);
  });

  it('preserves a Storyboard-specific reference when linking a shared Script character', () => {
    const reference = { path: '/private/lin-custom.png', mimeType: 'image/png' as const };
    const merged = mergeSharedCharactersIntoStoryboard({
      ...board.content,
      characters: [{ ...board.content.characters[0], reference }],
    }, [{
      id: '66666666-6666-4666-8666-666666666666', name: 'Lin', appearance: 'Blue coat',
      portraitUrl: '/api/script-character-profiles/66666666-6666-4666-8666-666666666666/portrait',
    }]);

    expect(merged.characters[0].reference).toBe(reference);
  });

  it('includes previously generated characters absent from the original Storyboard cast', () => {
    const merged = mergeSharedCharactersIntoStoryboard(board.content, [{
      id: '66666666-6666-4666-8666-666666666666', name: 'Sol', appearance: 'Yellow hat',
      portraitUrl: '/api/script-character-profiles/66666666-6666-4666-8666-666666666666/portrait',
    }]);

    expect(merged.characters[2]).toMatchObject({
      name: 'Sol', scriptCharacterId: '66666666-6666-4666-8666-666666666666',
    });
  });

  it('reuses the existing portrait in character position controls and on stage without regeneration', async () => {
    render(<ScriptStoryboardView storyboard={board} userId={board.created_by} characterProfiles={[{
      id: '66666666-6666-4666-8666-666666666666', name: 'Lin', appearance: 'Blue coat',
      portraitUrl: '/api/script-character-profiles/66666666-6666-4666-8666-666666666666/portrait?assetId=portrait',
    }]} />);

    const panel = screen.getByRole('complementary', { name: 'Shot properties' });
    const preview = await within(panel).findByAltText('Lin stage portrait');
    expect(preview.getAttribute('src')).toBe('/api/script-character-profiles/66666666-6666-4666-8666-666666666666/portrait');
    const stage = screen.getByRole('region', { name: 'Storyboard stage' });
    expect(within(stage).getByAltText('Lin').getAttribute('src')).toBe(preview.getAttribute('src'));
    fireEvent.click(within(panel).getByLabelText('Show Lin on stage'));
    expect(within(stage).queryByAltText('Lin')).toBeNull();
    fireEvent.click(within(panel).getByLabelText('Show Lin on stage'));
    expect(within(stage).getByAltText('Lin')).toBeTruthy();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/generate'))).toHaveLength(0);
  });

  beforeEach(() => {
    window.localStorage.clear();
    saveBlob.mockClear();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: jest.fn(() => ({
        matches: false, media: '', onchange: null,
        addEventListener: jest.fn(), removeEventListener: jest.fn(),
        addListener: jest.fn(), removeListener: jest.fn(), dispatchEvent: jest.fn(),
      })),
    });
    fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/storyboard-templates')) return response({ templates: [template] });
      if (url.endsWith('/generate')) {
        return response({ storyboard: { ...board, revision: 5, content: board.content } });
      }
      if (url.endsWith('/shots/door/backdrop')) {
        return response({ storyboard: {
          ...board,
          revision: 5,
          content: {
            ...board.content,
            shots: board.content.shots.map((shot) => shot.id === 'door' ? {
              ...shot,
              artwork: undefined,
              backdrop: {
                path: 'private/uploaded-room.webp', mimeType: 'image/webp',
                width: 1920, height: 1080,
              },
            } : shot),
          },
        } });
      }
      if (url.endsWith('/import')) {
        const request = JSON.parse(String(init?.body));
        if (request.mode === 'preview') {
          return response({ preview: { diff: { added: 1, removed: 0, invalidated: 1 }, fingerprint: 'next', sourceChanged: true } });
        }
        return response({ storyboard: { ...board, revision: 6, content: board.content } });
      }
      if (init?.method === 'PATCH') {
        return response({ storyboard: { ...board, revision: 5, content: JSON.parse(String(init.body)).content } });
      }
      if (url.includes('/export?shotId=')) return response({});
      if (url.endsWith('/export')) return response({});
      throw new Error(`Unexpected request: ${url}`);
    });
    global.fetch = fetchMock as typeof fetch;
  });

  afterEach(cleanup);

  it('edits persisted shot direction, ordered effects, branch targets, cast, and position', async () => {
    render(<ScriptStoryboardView storyboard={board} userId={board.created_by} />);
    await screen.findByRole('option', { name: 'Quiet reveal' });

    const panel = screen.getByRole('complementary', { name: 'Shot properties' });
    fireEvent.change(within(panel).getByLabelText('Dialogue / narration'), {
      target: { value: 'A colder draft answers.' },
    });
    expect((within(panel).getByLabelText('Dialogue / narration') as HTMLTextAreaElement).value).toBe('A colder draft answers.');

    fireEvent.click(within(panel).getByRole('button', { name: 'Choose speaker' }));
    fireEvent.click(within(panel).getByRole('option', { name: 'Mei' }));
    expect(within(panel).getByRole('button', { name: 'Choose speaker' }).textContent).toContain('Mei');

    fireEvent.change(within(panel).getByLabelText('Scene / backdrop'), { target: { value: 'West hall' } });
    fireEvent.change(within(panel).getByLabelText('Duration (seconds)'), { target: { value: '9' } });
    fireEvent.change(within(panel).getByLabelText('Camera movement'), { target: { value: 'pan-right' } });
    expect((within(panel).getByLabelText('Duration (seconds)') as HTMLInputElement).value).toBe('9');
    expect((within(panel).getByLabelText('Camera movement') as HTMLSelectElement).value).toBe('pan-right');

    fireEvent.click(within(panel).getByRole('button', { name: 'Move camera-shake earlier' }));
    const checkedEffects = within(within(panel).getByRole('group', { name: 'Ordered effects' }))
      .getAllByRole('checkbox', { checked: true });
    expect(checkedEffects.map((effect) => effect.getAttribute('value'))).toEqual(['camera-shake', 'fade-in']);

    fireEvent.change(within(panel).getByLabelText('Choice 1'), { target: { value: 'Run upstairs' } });
    fireEvent.change(within(panel).getByLabelText('Choice 1 target'), { target: { value: 'door' } });
    expect((within(panel).getByLabelText('Choice 1 target') as HTMLSelectElement).value).toBe('door');

    fireEvent.click(within(panel).getByRole('button', { name: 'Move Lin right' }));
    expect(within(panel).getByText('Position 2 of 2')).toBeTruthy();
    fireEvent.click(within(panel).getByLabelText('Show Mei on stage'));
    expect((within(panel).getByLabelText('Show Mei on stage') as HTMLInputElement).checked).toBe(false);
    expect(within(panel).getByText('Generated artwork ready')).toBeTruthy();
  });

  it('edits board-level director notes and uploads a server-authored shot backdrop', async () => {
    render(<ScriptStoryboardView storyboard={board} userId={board.created_by} />);
    await screen.findByRole('option', { name: 'Quiet reveal' });

    const panel = screen.getByRole('complementary', { name: 'Shot properties' });
    fireEvent.change(within(panel).getByLabelText('Director notes'), {
      target: { value: 'Frame the rain against the window.' },
    });
    expect((within(panel).getByLabelText('Director notes') as HTMLTextAreaElement).value)
      .toBe('Frame the rain against the window.');

    const file = new File(['room'], 'room.webp', { type: 'image/webp' });
    fireEvent.change(within(panel).getByLabelText('Upload backdrop image'), {
      target: { files: [file] },
    });

    await screen.findByText('Backdrop uploaded.');
    const uploadCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/shots/door/backdrop'));
    expect(uploadCall).toBeTruthy();
    const form = uploadCall?.[1]?.body as FormData;
    expect(form.get('file')).toBe(file);
    expect(within(panel).getByText('Uploaded backdrop ready')).toBeTruthy();
    expect(screen.getByAltText('Guest room thumbnail').getAttribute('src')).toBe(
      `/api/storyboards/${board.id}/export?shotImageId=door`,
    );
  });

  it('wires generation, templates, preview, export, history, and Script updates', async () => {
    render(<ScriptStoryboardView storyboard={board} userId={board.created_by} />);

    fireEvent.click(screen.getByRole('button', { name: 'AI direction' }));
    await screen.findByText('Generation saved.');
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/generate$/), expect.objectContaining({ method: 'POST' }));

    fireEvent.click(screen.getByRole('button', { name: 'Generate shot artwork' }));
    await screen.findByText('Generation saved.');

    await screen.findByRole('option', { name: 'Quiet reveal' });
    fireEvent.change(screen.getByLabelText('Dialogue / narration'), {
      target: { value: 'Unsaved template checkpoint.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Load template' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace shots' }));
    expect(screen.getByRole('heading', { name: 'Quiet reveal' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('heading', { name: 'Rainy Manor board' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.getByRole('heading', { name: 'Quiet reveal' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Full preview' }));
    expect(await screen.findByRole('dialog', { name: 'Storyboard preview' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));

    fireEvent.click(screen.getByRole('button', { name: 'Export HTML' }));
    await waitFor(() => expect(saveBlob).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: 'Update from Script' }));
    expect(await screen.findByRole('dialog', { name: 'Confirm Storyboard update' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Update Storyboard' }));
    await screen.findByText('Storyboard updated from the saved Script.');
  });

  it('opens shot properties as a keyboard-modal narrow-screen drawer', async () => {
    (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
      matches: query === '(max-width: 900px)', media: query, onchange: null,
      addEventListener: jest.fn(), removeEventListener: jest.fn(),
      addListener: jest.fn(), removeListener: jest.fn(), dispatchEvent: jest.fn(),
    }));
    render(<ScriptStoryboardView storyboard={board} userId={board.created_by} />);
    await screen.findByRole('option', { name: 'Quiet reveal' });

    expect(screen.queryByRole('complementary', { name: 'Shot properties' })).toBeNull();
    const trigger = screen.getByRole('button', { name: 'Open shot properties' });
    trigger.focus();
    fireEvent.click(trigger);
    const drawer = screen.getByRole('dialog', { name: 'Shot properties' });
    const close = within(drawer).getByRole('button', { name: 'Close shot properties' });
    const focusable = Array.from(drawer.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
    ));
    const last = focusable.at(-1)!;
    expect(document.activeElement).toBe(close);
    expect(trigger.closest('main')?.hasAttribute('inert')).toBe(true);

    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(drawer, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Shot properties' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.closest('main')?.hasAttribute('inert')).toBe(false);
  });
});
