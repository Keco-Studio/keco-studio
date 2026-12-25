/** @jest-environment jsdom */

import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AssetRow } from '@/lib/types/libraryAssets';
import type { ScriptDialogueCharacter } from '@/lib/script-system/scriptDialogueBlocks';
import type {
  ScriptStoryboardInput,
  ScriptStoryboardState,
} from './useScriptStoryboard';

const replace = jest.fn();
const waitForIdle = jest.fn(async () => true);
const insertSourceBlock = jest.fn(async (_input: unknown) => true);
const retryStoryboard = jest.fn();
const refreshStoryboard = jest.fn();
const useScriptStoryboard = jest.fn((_: ScriptStoryboardInput): ScriptStoryboardState => ({
  storyboard: null,
  loading: true,
  creating: false,
  error: null,
  retry: retryStoryboard,
  refresh: refreshStoryboard,
}));
let mockSearchParams = new URLSearchParams();
let mockDialogueCharacters: ScriptDialogueCharacter[] = [];

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => mockSearchParams,
}));
jest.mock('./ScriptSplitView.module.css', () => ({}));
jest.mock('../libraries/components/VisualNovelScriptView.module.css', () => ({
  choicePanel: 'choicePanel',
}));
jest.mock('./useScriptDialogueEditor', () => ({
  useScriptDialogueEditor: () => ({
    enabled: false,
    characters: mockDialogueCharacters,
    blocks: [],
    editingBlockId: null,
    setEditingBlockId: () => {},
    finishEditingBlock: () => {},
    isBusy: false,
    canUndo: false,
    canRedo: false,
    waitForIdle,
    refreshAfterFlow: async () => {},
    insertSourceBlock,
    saveSourceBlock: async () => true,
    deleteSourceBlock: async () => true,
    convertSourceBlock: async () => true,
    insertAfterBlock: async () => {},
    saveBlock: async () => {},
    deleteBlock: async () => {},
    reorderBlock: async () => {},
    undo: async () => {},
    redo: async () => {},
  }),
}));
jest.mock('./useScriptStoryboard', () => ({
  useScriptStoryboard: (input: ScriptStoryboardInput) => useScriptStoryboard(input),
}));

import {
  resolveSelectedPlotNodeId,
  resolveOptionTargetPlotNodeId,
  ScriptSplitView,
} from './ScriptSplitView';
import { ScriptWorkspaceTabs } from './ScriptWorkspaceTabs';

beforeAll(() => {
  const getComputedStyle = window.getComputedStyle.bind(window);
  window.getComputedStyle = (element: Element) => getComputedStyle(element);
});

beforeEach(() => {
  window.localStorage.clear();
  mockSearchParams = new URLSearchParams();
  mockDialogueCharacters = [];
  replace.mockReset();
  waitForIdle.mockClear();
  waitForIdle.mockResolvedValue(true);
  insertSourceBlock.mockClear();
  retryStoryboard.mockClear();
  refreshStoryboard.mockClear();
  useScriptStoryboard.mockClear();
  useScriptStoryboard.mockReturnValue({
    storyboard: null,
    loading: true,
    creating: false,
    error: null,
    retry: retryStoryboard,
    refresh: refreshStoryboard,
  });
});

afterEach(cleanup);

const rows: AssetRow[] = [
  { id: 'r1', libraryId: 'lib', name: 'background', propertyValues: { type: '4', content: 'Plot background' } },
  { id: 'r2', libraryId: 'lib', name: 'line', propertyValues: { type: '3', content: 'FIRST_PLOT_CONTENT' } },
  { id: 'r3', libraryId: 'lib', name: 'opening', propertyValues: { type: '4', content: 'Opening dialogue' } },
  { id: 'r4', libraryId: 'lib', name: 'line', propertyValues: { type: '1', name: 'You', content: 'SECOND_PLOT_CONTENT' } },
];

describe('ScriptSplitView plot selection', () => {
  it('accepts refreshed branch connections without replacing the dialogue rows', () => {
    mockSearchParams = new URLSearchParams('view=flow');
    const props = {
      userId: 'current-user',
      libraryId: 'lib',
      rows,
      scriptColumns: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      flowRows: [],
    };
    const nodes = [
      { id: 'Start', label: 'First chapter', rowIndex: 0, rowIndexes: [0, 1] },
      { id: 'Ending', label: 'Second chapter', rowIndex: 2, rowIndexes: [2, 3] },
    ];
    const { rerender } = render(
      <ScriptSplitView {...props} persistedGraph={{ nodes, edges: [] }} />,
    );
    fireEvent.click(document.querySelector('[data-flow-node-id="Ending"]')!);

    rerender(<ScriptSplitView {...props} persistedGraph={{
      nodes,
      edges: [{ from: 'Start', to: 'Ending', optionText: 'Updated route', optionIndex: 0 }],
    }} />);

    expect(document.querySelector('[data-flow-edge-label]')?.textContent).toContain('Updated route');
    mockSearchParams = new URLSearchParams();
    rerender(<ScriptSplitView {...props} persistedGraph={{ nodes, edges: [] }} />);
    expect(screen.getByText('SECOND_PLOT_CONTENT')).not.toBeNull();
    expect(screen.queryByText('FIRST_PLOT_CONTENT')).toBeNull();
  });

  it('keeps the same branch when row insertion rebuilds graph node ids', () => {
    const graph = {
      nodes: [
        { id: 'rebuilt-first', label: 'First', rowIndex: 0, rowIndexes: [0, 1] },
        { id: 'rebuilt-branch', label: 'Branch', rowIndex: 2, rowIndexes: [2, 3, 4] },
      ],
      edges: [],
    };
    const currentRows: AssetRow[] = [
      { id: 'first', libraryId: 'lib', name: 'first', propertyValues: {} },
      { id: 'first-line', libraryId: 'lib', name: 'first-line', propertyValues: {} },
      { id: 'branch-anchor', libraryId: 'lib', name: 'branch-anchor', propertyValues: {} },
      { id: 'new-action', libraryId: 'lib', name: 'new-action', propertyValues: {} },
      { id: 'new-speech', libraryId: 'lib', name: 'new-speech', propertyValues: {} },
    ];

    expect(resolveSelectedPlotNodeId({
      libraryId: 'lib',
      selectedLibraryId: 'lib',
      selectedNodeId: 'old-branch-id',
      anchorRowId: 'branch-anchor',
      rows: currentRows,
      graph,
    })).toBe('rebuilt-branch');
  });

  it('resolves option targets against full rows and the owning graph node', () => {
    const graph = {
      nodes: [
        { id: 'entry', label: 'Entry', rowIndex: 0, rowIndexes: [0, 1] },
        { id: 'branch', label: 'Branch', rowIndex: 2, rowIndexes: [2, 3] },
      ],
      edges: [],
    };
    const labelledRows: AssetRow[] = [
      { id: 'r1', libraryId: 'lib', name: 'one', propertyValues: { label: 'Start' } },
      { id: 'r2', libraryId: 'lib', name: 'two', propertyValues: {} },
      { id: 'r3', libraryId: 'lib', name: 'three', propertyValues: { label: 'BranchLabel' } },
      { id: 'r4', libraryId: 'lib', name: 'four', propertyValues: {} },
    ];

    expect(resolveOptionTargetPlotNodeId('BranchLabel', labelledRows, 'label', graph))
      .toBe('branch');
    expect(resolveOptionTargetPlotNodeId('Missing', labelledRows, 'label', graph))
      .toBeUndefined();
  });

  it('renders only the entry plot rows in Dialogue and all plot nodes in Flow Chart', () => {
    const dialogueMarkup = renderToStaticMarkup(
      <ScriptSplitView
        userId="current-user"
        libraryId="lib"
        rows={rows}
        scriptColumns={{ typeKey: 'type', nameKey: 'name', contentKey: 'content' }}
        flowRows={[]}
        persistedGraph={{
          nodes: [
            { id: 'Start', label: 'Plot background', rowIndex: 0, rowIndexes: [0, 1] },
            { id: 'Opening', label: 'Opening dialogue', rowIndex: 2, rowIndexes: [2, 3] },
          ],
          edges: [{ from: 'Start', to: 'Opening' }],
        }}
      />
    );

    expect(dialogueMarkup).toContain('FIRST_PLOT_CONTENT');
    expect(dialogueMarkup).not.toContain('SECOND_PLOT_CONTENT');
    expect(dialogueMarkup).toContain('data-testid="script-branch-name"');
    expect(dialogueMarkup).not.toContain('data-flow-node-id');
    expect(dialogueMarkup).not.toContain('choicePanel');
    expect(dialogueMarkup).not.toContain('Restart');

    mockSearchParams = new URLSearchParams('view=flow');
    const flowMarkup = renderToStaticMarkup(
      <ScriptSplitView
        userId="current-user"
        libraryId="lib"
        rows={rows}
        scriptColumns={{ typeKey: 'type', nameKey: 'name', contentKey: 'content' }}
        flowRows={[]}
        persistedGraph={{
          nodes: [
            { id: 'Start', label: 'Plot background', rowIndex: 0, rowIndexes: [0, 1] },
            { id: 'Opening', label: 'Opening dialogue', rowIndex: 2, rowIndexes: [2, 3] },
          ],
          edges: [{ from: 'Start', to: 'Opening' }],
        }}
      />
    );

    expect(flowMarkup.match(/data-flow-node-id=/g)).toHaveLength(2);
    expect(flowMarkup).toContain('Plot background');
    expect(flowMarkup).toContain('Opening dialogue');
    expect(flowMarkup).not.toContain('FIRST_PLOT_CONTENT');
  });

  it('projects content-bearing scene rows through the production conversation model', () => {
    const markup = renderToStaticMarkup(
      <ScriptSplitView
        userId="current-user"
        libraryId="lib"
        rows={[
          {
            id: 'speaker-row',
            libraryId: 'lib',
            name: 'speaker-row',
            propertyValues: {
              label: 'Start',
              type: '4',
              name: 'Speaker',
              content: 'VISIBLE_SCENE_CONTENT',
            },
          },
        ]}
        scriptColumns={{
          labelKey: 'label',
          typeKey: 'type',
          nameKey: 'name',
          contentKey: 'content',
        }}
        flowRows={[]}
        persistedGraph={{
          nodes: [{ id: 'entry', label: 'Entry', rowIndex: 0, rowIndexes: [0] }],
          edges: [],
        }}
      />
    );

    expect(markup).toContain('Scene Start');
  });

  it('prefers the persisted plot graph over row-derived branch edges', () => {
    const props = {
      userId: 'current-user',
      libraryId: 'lib',
      rows,
      scriptColumns: { typeKey: 'type', nameKey: 'name', contentKey: 'content' },
      flowRows: [],
      persistedGraph: {
        nodes: [
          { id: 'Suspense', label: 'Suspense intro', rowIndex: 2, rowIndexes: [2, 3] },
          { id: 'Route', label: 'Careful route', rowIndex: 0, rowIndexes: [0, 1] },
        ],
        edges: [{ from: 'Suspense', to: 'Route', optionText: 'East guest room', optionIndex: 0 }],
      },
    };
    const dialogueMarkup = renderToStaticMarkup(
      <ScriptSplitView
        {...props}
      />
    );

    expect(dialogueMarkup).toContain('SECOND_PLOT_CONTENT');
    expect(dialogueMarkup).not.toContain('FIRST_PLOT_CONTENT');

    mockSearchParams = new URLSearchParams('view=flow');
    const flowMarkup = renderToStaticMarkup(<ScriptSplitView {...props} />);
    expect(flowMarkup).toContain('Suspense intro');
    expect(flowMarkup).toContain('Careful route');
    expect(flowMarkup).toContain('East guest room');
  });

  it('shows filled choices at the bottom of a plot node without a Restart toolbar', () => {
    const choiceRows: AssetRow[] = [
      {
        id: 'choice',
        libraryId: 'lib',
        name: 'choice',
        propertyValues: {
          label: 'Start',
          type: '1',
          name: 'Guide',
          content: 'Choose a path',
          option0: 'Open the door',
          option0Next: 'Jump Door',
          option1: '   ',
          option1Next: 'Jump Hidden',
        },
      },
      {
        id: 'speaker-choice',
        libraryId: 'lib',
        name: 'speaker-choice',
        propertyValues: {
          name: 'Speaker',
          option0: 'Take the stairs',
          option0Next: 'Jump Stairs',
        },
      },
    ];
    const markup = renderToStaticMarkup(
      <ScriptSplitView
        userId="current-user"
        libraryId="lib"
        rows={choiceRows}
        scriptColumns={{
          labelKey: 'label',
          typeKey: 'type',
          nameKey: 'name',
          contentKey: 'content',
          options: [0, 1].map((index) => ({
            index,
            textKey: `option${index}`,
            nextKey: `option${index}Next`,
          })),
        }}
        flowRows={[]}
        persistedGraph={{
          nodes: [{ id: 'entry', label: 'Entry', rowIndex: 0, rowIndexes: [0, 1] }],
          edges: [],
        }}
      />
    );

    expect(markup).toContain('Open the door');
    expect(markup).toContain('aria-label="Player choice"');
    expect(markup).toContain('Take the stairs');
    expect(markup).not.toContain('Hidden');
    expect(markup).not.toContain('Restart');
  });

  it('shows choices when the selected node contains only a filtered Speaker row', () => {
    const markup = renderToStaticMarkup(
      <ScriptSplitView
        userId="current-user"
        libraryId="lib"
        rows={[{
          id: 'speaker-choice',
          libraryId: 'lib',
          name: 'speaker-choice',
          propertyValues: {
            name: 'Speaker',
            option0: 'Continue onward',
            option0Next: 'Jump Next',
          },
        }]}
        scriptColumns={{
          nameKey: 'name',
          options: [{ index: 0, textKey: 'option0', nextKey: 'option0Next' }],
        }}
        flowRows={[]}
        persistedGraph={{
          nodes: [{ id: 'entry', label: 'Entry', rowIndex: 0, rowIndexes: [0] }],
          edges: [],
        }}
      />
    );

    expect(markup).toContain('Continue onward');
    expect(markup).not.toContain('No script data');
  });

  it('renders the workspace without template actions', () => {
    mockSearchParams = new URLSearchParams('view=flow');
    const markup = renderToStaticMarkup(
      <ScriptSplitView
        userId="current-user"
        libraryId="lib"
        libraryName="Midnight Guest Room"
        rows={rows}
        scriptColumns={{ typeKey: 'type', nameKey: 'name', contentKey: 'content' }}
        flowRows={[]}
        persistedGraph={{
          nodes: [
            { id: 'Start', label: 'Guest Room', rowIndex: 0, rowIndexes: [0, 1] },
            { id: 'Ending', label: 'End of the Hallway', rowIndex: 2, rowIndexes: [2, 3] },
          ],
          edges: [{ from: 'Start', to: 'Ending' }],
        }}
      />,
    );

    expect(markup).toContain('Story Script');
    expect(markup).toContain('Midnight Guest Room');
    expect(markup).not.toContain('aria-label="Story Structure"');
    expect(markup).not.toContain('Templates');
    expect(markup).not.toContain('Save as Template');
    expect(markup).not.toContain('Structure Check');
    expect(markup).not.toContain('aria-label="Save Script"');
    expect(markup).toContain('Branch Structure');
    expect(markup).not.toContain('Generate Animation');
  });

  it('keeps the original compact branch tree when a project context is available', () => {
    mockSearchParams = new URLSearchParams('view=flow');
    const markup = renderToStaticMarkup(
      <ScriptSplitView
        userId="current-user"
        projectId="project-1"
        libraryId="lib"
        rows={rows}
        scriptColumns={{ typeKey: 'type', nameKey: 'name', contentKey: 'content' }}
        flowRows={[]}
        persistedGraph={{
          nodes: [
            { id: 'Start', label: 'Opening', rowIndex: 0, rowIndexes: [0, 1] },
            { id: 'Ending', label: 'Ending', rowIndex: 2, rowIndexes: [2, 3] },
          ],
          edges: [{ from: 'Start', to: 'Ending' }],
        }}
        supabase={{} as SupabaseClient}
      />,
    );

    expect(markup).toContain('aria-label="Script flow chart"');
    expect(markup).toContain('data-flow-route="direct"');
    expect(markup).not.toContain('role="status"');
    expect(markup).not.toContain('data-flow-card-kind');
    expect(markup).not.toContain('aria-label="Flow zoom controls"');
  });

});

describe('Script workspace views', () => {
  it.each(['generate', 'upload'] as const)('saves the current speaker name and appearance before %s', async (mode) => {
    mockDialogueCharacters = [{ name: 'You', letter: 'Y', color: 'blue', speechType: '1' }];
    const originalFetch = globalThis.fetch;
    const fetchMock = jest.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockImplementation(async (input, init) => ({
        ok: true,
        json: async () => String(input).endsWith('/portrait')
          ? { character: { id: '11111111-1111-4111-8111-111111111111', name: 'You', appearance: 'Long black hair', portrait_asset_id: 'portrait-1' } }
          : init?.method === 'POST'
            ? { character: { ...JSON.parse(init.body as string).profile, id: '11111111-1111-4111-8111-111111111111' } }
            : { characters: [], libraryTables: [] },
      } as Response));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: fetchMock });
    try {
      render(<ScriptSplitView userId="actor" projectId="project" libraryId="script" rows={rows.slice(-1)}
        scriptColumns={{ typeKey: 'type', nameKey: 'name', contentKey: 'content' }} flowRows={[]}
        supabase={{} as SupabaseClient} />);
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      fireEvent.click(screen.getByRole('button', { name: 'Edit profile for You' }));
      fireEvent.change(screen.getByLabelText('Appearance'), { target: { value: 'Long black hair' } });
      if (mode === 'upload') {
        fireEvent.change(screen.getByLabelText('Upload portrait'), {
          target: { files: [new File(['portrait'], 'you.png', { type: 'image/png' })] },
        });
      } else {
        fireEvent.click(screen.getByRole('button', { name: 'Generate portrait for You' }));
      }
      await waitFor(() => expect(screen.getByAltText('You portrait')).not.toBeNull());
      const saveCall = fetchMock.mock.calls.find(([input, init]) => (
        String(input) === '/api/script-character-profiles' && init?.method === 'POST'
      ));
      expect(JSON.parse(saveCall![1]!.body as string).profile).toEqual(expect.objectContaining({
        name: 'You', appearance: 'Long black hair',
      }));
      expect(fetchMock.mock.calls.find(([input]) => String(input).endsWith('/portrait'))?.[0])
        .toBe('/api/script-character-profiles/11111111-1111-4111-8111-111111111111/portrait');
    } finally {
      Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: originalFetch });
    }
  });

  it.each(['generate', 'upload', 'preset'] as const)('persists a new cast character with %s portrait handling', async (mode) => {
    const originalFetch = globalThis.fetch;
    const saved = {
      id: '11111111-1111-4111-8111-111111111111', name: 'Sol', appearance: 'A fisher',
      avatar_preset: 'hat', hair_color: '#c98a35', clothing_color: '#15803d', staging: 'auto',
      source_library_id: null, source_asset_id: null, portrait_asset_id: null as string | null,
    };
    const fetchMock = jest.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockImplementation(async (input, init) => ({
        ok: true,
        json: async () => String(input).endsWith('/portrait')
          ? { character: { ...saved, portrait_asset_id: 'portrait-1' } }
          : init?.method === 'POST' ? { character: saved } : { characters: [], libraryTables: [] },
      } as Response));
    Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: fetchMock });
    try {
      render(<ScriptSplitView userId="actor" projectId="project" libraryId="script" rows={[]}
        scriptColumns={{ typeKey: 'type', nameKey: 'name', contentKey: 'content' }} flowRows={[]}
        supabase={{} as SupabaseClient} />);
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      fireEvent.click(screen.getByRole('button', { name: 'Add or select character' }));
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sol' } });
      const file = new File(['portrait'], 'sol.png', { type: 'image/png' });
      if (mode === 'upload') fireEvent.change(screen.getByLabelText('Upload portrait'), { target: { files: [file] } });
      if (mode === 'preset') fireEvent.click(screen.getByLabelText('Generate portrait automatically'));
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add character' })).toBeNull());
      expect(screen.getByRole('button', { name: 'Cast character Sol' })).not.toBeNull();
      const portraitCalls = fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/portrait'));
      expect(portraitCalls).toHaveLength(mode === 'preset' ? 0 : 1);
      if (mode !== 'preset') {
        expect(portraitCalls[0][0]).toBe(`/api/script-character-profiles/${saved.id}/portrait`);
        expect(screen.getByAltText('Sol portrait').getAttribute('src')).toContain('assetId=portrait-1');
        if (mode === 'upload') expect((portraitCalls[0][1]?.body as FormData).get('file')).toBe(file);
        else expect(JSON.parse(portraitCalls[0][1]?.body as string)).toEqual({ action: 'generate' });
      }
      expect(insertSourceBlock).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: originalFetch });
    }
  });

  const workspace = (userId = 'current-user') => {
    return (
    <ScriptSplitView
      userId={userId}
      projectId="project-1"
      libraryId="lib"
      libraryName="Midnight Guest Room"
      rows={rows}
      scriptColumns={{ typeKey: 'type', nameKey: 'name', contentKey: 'content' }}
      flowRows={[]}
      persistedGraph={{
        nodes: [
          { id: 'Start', label: 'Guest Room', rowIndex: 0, rowIndexes: [0, 1] },
          { id: 'Ending', label: 'Hallway', rowIndex: 2, rowIndexes: [2, 3] },
        ],
        edges: [{ from: 'Start', to: 'Ending' }],
      }}
    />
    );
  };

  it('renders all view labels and only the default Dialogue surface', () => {
    const markup = renderToStaticMarkup(workspace());

    expect(markup).toContain('Dialogue');
    expect(markup).toContain('Flow Chart');
    expect(markup).toContain('Storyboard');
    expect(markup).toContain('FIRST_PLOT_CONTENT');
    expect(markup).not.toContain('aria-label="Script flow chart"');
    expect(markup).not.toContain('role="separator"');
    expect(useScriptStoryboard).toHaveBeenCalledWith({
      projectId: 'project-1',
      libraryId: 'lib',
      libraryName: 'Midnight Guest Room',
      enabled: false,
    });
  });

  it.each(['loading', 'creating'] as const)('shows the Storyboard workspace immediately while %s without a loading interstitial', async (phase) => {
    useScriptStoryboard.mockReturnValue({
      storyboard: null, loading: true, creating: phase === 'creating', error: null,
      retry: retryStoryboard, refresh: refreshStoryboard,
    });
    mockSearchParams = new URLSearchParams('view=board');
    render(workspace());

    expect(screen.getByRole('region', { name: 'Storyboard' }).getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Midnight Guest Room board' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Storyboard rehearsal' })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'Shot properties' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText(/Loading Storyboard|Creating Storyboard|Preparing the Storyboard workspace/)).toBeNull();
    expect(screen.queryByText('FIRST_PLOT_CONTENT')).toBeNull();
    expect(useScriptStoryboard).toHaveBeenCalledWith(expect.objectContaining({
      enabled: true,
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Dialogue' }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/script-system/project-1/script/lib'));
  });

  it('keeps Storyboard resolution failures inside the board surface and retries explicitly', () => {
    useScriptStoryboard.mockReturnValue({
      storyboard: null,
      loading: false,
      creating: false,
      error: 'Unable to prepare this board.',
      retry: retryStoryboard,
      refresh: refreshStoryboard,
    });
    const dialogueMarkup = renderToStaticMarkup(workspace());
    expect(dialogueMarkup).toContain('FIRST_PLOT_CONTENT');
    expect(dialogueMarkup).not.toContain('Unable to prepare this board.');

    mockSearchParams = new URLSearchParams('view=board');
    render(workspace());
    expect(screen.getByRole('heading', { name: 'Storyboard unavailable' })).toBeTruthy();
    expect(screen.getByText('Unable to prepare this board.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retryStoryboard).toHaveBeenCalledTimes(1);
  });

  it('embeds the resolved Storyboard workspace on the board surface', () => {
    mockSearchParams = new URLSearchParams('view=board');
    const { rerender } = render(workspace());
    expect(screen.getByRole('region', { name: 'Storyboard' }).getAttribute('aria-busy')).toBe('true');

    useScriptStoryboard.mockReturnValue({
      storyboard: {
        id: 'board-1',
        project_id: 'project-1',
        folder_id: null,
        name: 'Midnight Guest Room board',
        source_script_library_id: 'lib',
        source_version: '1',
        source_fingerprint: 'script-v1',
        content: {
          version: 1,
          name: 'Midnight Guest Room board',
          directorNotes: '',
          dialogue: [],
          characters: [],
          shots: [],
          source: null,
        },
        revision: 1,
        created_by: 'user-1',
        created_at: '2026-12-25T00:00:00.000Z',
        updated_at: '2026-12-25T00:00:00.000Z',
      },
      loading: false,
      creating: false,
      error: null,
      retry: retryStoryboard,
      refresh: refreshStoryboard,
    });
    rerender(workspace());

    expect(screen.getByRole('region', { name: 'Storyboard' }).getAttribute('aria-busy')).toBe('false');
    expect(screen.getByText('Storyboard · revision 1')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Midnight Guest Room board' })).toBeTruthy();
  });

  it('namespaces embedded Storyboard recovery by the current user', () => {
    const storyboard = {
      id: 'board-1',
      project_id: 'project-1',
      folder_id: null,
      name: 'Midnight Guest Room board',
      source_script_library_id: 'lib',
      source_version: '1',
      source_fingerprint: 'script-v1',
      content: {
        version: 1 as const,
        name: 'Midnight Guest Room board',
        directorNotes: '',
        dialogue: [],
        characters: [],
        shots: [],
        source: null,
      },
      revision: 1,
      created_by: 'storyboard-creator',
      created_at: '2026-12-25T00:00:00.000Z',
      updated_at: '2026-12-25T00:00:00.000Z',
    };
    useScriptStoryboard.mockReturnValue({
      storyboard,
      loading: false,
      creating: false,
      error: null,
      retry: retryStoryboard,
      refresh: refreshStoryboard,
    });
    window.localStorage.setItem('keco.storyboard.draft.v1:current-user:board-1', JSON.stringify({
      storyboardId: 'board-1',
      userId: 'current-user',
      baseRevision: 1,
      content: { ...storyboard.content, name: 'Recovered current-user edit' },
      savedAt: '2026-12-25T00:01:00.000Z',
    }));
    window.localStorage.setItem('keco.storyboard.draft.v1:storyboard-creator:board-1', JSON.stringify({
      storyboardId: 'board-1',
      userId: 'storyboard-creator',
      baseRevision: 1,
      content: { ...storyboard.content, name: 'Wrong creator draft' },
      savedAt: '2026-12-25T00:02:00.000Z',
    }));
    mockSearchParams = new URLSearchParams('view=board');

    render(workspace('current-user'));

    expect(screen.getByRole('alert').textContent).toContain('newer browser recovery draft');
    fireEvent.click(screen.getByRole('button', { name: 'Restore draft' }));
    expect(screen.getByRole('heading', { name: 'Recovered current-user edit' })).toBeTruthy();
    expect(screen.queryByText('Wrong creator draft')).toBeNull();
  });

  it('waits for a current authenticated user instead of falling back to the Storyboard creator', () => {
    const storyboard = {
      id: 'board-1', project_id: 'project-1', folder_id: null,
      name: 'Collaborator board', source_script_library_id: 'lib',
      source_version: '1', source_fingerprint: 'script-v1', revision: 1,
      created_by: 'storyboard-creator', created_at: '2026-12-25T00:00:00.000Z',
      updated_at: '2026-12-25T00:00:00.000Z',
      content: {
        version: 1 as const, name: 'Collaborator board', directorNotes: '', dialogue: [],
        characters: [], shots: [], source: null,
      },
    };
    useScriptStoryboard.mockReturnValue({
      storyboard, loading: false, creating: false, error: null,
      retry: retryStoryboard, refresh: refreshStoryboard,
    });
    window.localStorage.setItem('keco.storyboard.draft.v1:storyboard-creator:board-1', JSON.stringify({
      storyboardId: 'board-1', userId: 'storyboard-creator', baseRevision: 1,
      content: { ...storyboard.content, name: 'Creator-only recovery' },
      savedAt: '2026-12-25T00:02:00.000Z',
    }));
    mockSearchParams = new URLSearchParams('view=board');

    render(workspace(''));

    expect(screen.getByRole('region', { name: 'Storyboard' }).getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('region', { name: 'Storyboard rehearsal' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText(/newer browser recovery draft/i)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Creator-only recovery' })).toBeNull();
  });

  it('replaces the route with the canonical selected-view URL', async () => {
    const { rerender } = render(workspace());

    fireEvent.click(screen.getByRole('button', { name: 'Flow Chart' }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/script-system/project-1/script/lib?view=flow'));
    expect(waitForIdle).toHaveBeenCalledTimes(1);
    expect(waitForIdle.mock.invocationCallOrder[0]).toBeLessThan(replace.mock.invocationCallOrder[0]);
    mockSearchParams = new URLSearchParams('view=flow');
    rerender(workspace());
    fireEvent.click(screen.getByRole('button', { name: 'Dialogue' }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/script-system/project-1/script/lib'));
  });

  it('flushes a footer-created inline draft before switching views', async () => {
    render(workspace());
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Narration' }));
    fireEvent.change(screen.getByLabelText('New narration below conversation'), {
      target: { value: 'A bell rings.' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Flow Chart' }));

    await waitFor(() => expect(insertSourceBlock).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'narration', text: 'A bell rings.',
    })));
    expect(insertSourceBlock.mock.invocationCallOrder[0])
      .toBeLessThan(replace.mock.invocationCallOrder[0]);
  });

  it('keeps a failed new-choice draft and blocks view replacement', async () => {
    const originalFetch = globalThis.fetch;
    const fetchMock = jest.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          rows: [{ id: 'choice-row', values: { Label: 'Start', Option0: 'Stay' } }],
          fingerprint: 'a'.repeat(32),
          canEdit: true,
          diagnostics: [],
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ error: 'Choice save failed.' }),
      } as Response);
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: fetchMock,
    });
    replace.mockClear();

    try {
      render(
        <ScriptSplitView
          userId="current-user"
          projectId="project-1"
          libraryId="lib"
          rows={[{
            id: 'choice-row',
            libraryId: 'lib',
            name: 'choice-row',
            propertyValues: {
              label: 'Start',
              type: '2',
              name: 'Guide',
              content: 'Choose.',
              option0: 'Stay',
            },
          }]}
          scriptColumns={{
            labelKey: 'label',
            typeKey: 'type',
            nameKey: 'name',
            contentKey: 'content',
            options: [{ index: 0, textKey: 'option0', nextKey: 'option0Next' }],
          }}
          flowRows={[]}
          persistedGraph={{
            nodes: [{ id: 'Start', label: 'Start', rowIndex: 0, rowIndexes: [0] }],
            edges: [],
          }}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Add option' }));
      fireEvent.change(screen.getByLabelText('New option'), { target: { value: 'Leave' } });
      fireEvent.click(screen.getByRole('button', { name: 'Flow Chart' }));

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(replace).not.toHaveBeenCalled();
      expect((screen.getByLabelText('New option') as HTMLInputElement).value).toBe('Leave');
    } finally {
      Object.defineProperty(globalThis, 'fetch', {
        configurable: true,
        writable: true,
        value: originalFetch,
      });
    }
  });

  it('keeps the selected graph node when switching back to Dialogue', () => {
    mockSearchParams = new URLSearchParams('view=flow');
    const { rerender } = render(workspace());
    const endingNode = document.querySelector('[data-flow-node-id="Ending"]');
    expect(endingNode).not.toBeNull();
    fireEvent.click(endingNode!);

    mockSearchParams = new URLSearchParams();
    rerender(workspace());
    expect(screen.getByText('SECOND_PLOT_CONTENT')).not.toBeNull();
    expect(screen.queryByText('FIRST_PLOT_CONTENT')).toBeNull();
  });

});

describe('ScriptWorkspaceTabs', () => {
  it('moves focus with arrow keys and activates the focused view from the keyboard', () => {
    const onChange = jest.fn();
    render(<ScriptWorkspaceTabs value="dialogue" onChange={onChange} />);
    const dialogue = screen.getByRole('button', { name: 'Dialogue' });
    const flow = screen.getByRole('button', { name: 'Flow Chart' });

    expect(dialogue.getAttribute('aria-pressed')).toBe('true');
    dialogue.focus();
    fireEvent.keyDown(dialogue, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(flow);
    expect(flow.getAttribute('aria-pressed')).toBe('false');
    fireEvent.keyDown(flow, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('flow');
  });

  it('disables every view while dialogue persistence is busy', () => {
    render(<ScriptWorkspaceTabs value="dialogue" onChange={() => {}} disabled />);
    expect(screen.getAllByRole('button').every((button) => (
      (button as HTMLButtonElement).disabled
    ))).toBe(true);
  });
});
