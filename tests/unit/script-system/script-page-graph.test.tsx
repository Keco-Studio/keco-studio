/** @jest-environment jsdom */

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { queryKeys } from '@/lib/utils/queryKeys';
import type { AssetRow } from '@/lib/types/libraryAssets';
import type { StoryPlotPlan } from '@/lib/story-plot/schema';

const mockRouter = { replace: jest.fn() };
const mockMembership = {
  isMember: () => true,
  isLoading: false,
  isFetching: false,
  isFetched: true,
  isError: false,
};
const mockSummarize = jest.fn<Promise<{ titles: Record<string, string> }>, [unknown]>();
let mockSearchParams = new URLSearchParams('view=flow');
let mockRows: AssetRow[];

jest.mock('next/navigation', () => ({
  useParams: () => ({ projectId: 'project', libraryId: 'lib' }),
  useRouter: () => mockRouter,
  useSearchParams: () => mockSearchParams,
}));
jest.mock('@/lib/SupabaseContext', () => ({ useSupabase: () => undefined }));
jest.mock('@/lib/contexts/AuthContext', () => ({
  useAuth: () => ({ userProfile: { id: 'user' }, isLoading: false }),
}));
jest.mock('@/components/script-system/useScriptWorkspaceMembership', () => ({
  useScriptWorkspaceMembership: () => mockMembership,
}));
jest.mock('@/lib/services/libraryService', () => ({ getLibrary: jest.fn() }));
jest.mock('@/lib/services/libraryAssetsService', () => ({
  getLibraryAssetsWithProperties: async () => mockRows,
  getLibrarySchema: jest.fn(),
}));
jest.mock('@/lib/script-system/scriptPlotTitleClient', () => ({
  summarizeScriptPlotTitlesClient: (input: unknown) => mockSummarize(input),
}));
jest.mock('@/components/script-system/useScriptStoryboard', () => ({
  useScriptStoryboard: () => ({ storyboard: null, loading: false, error: null }),
}));
jest.mock('@/components/script-system/useScriptDialogueEditor', () => ({
  useScriptDialogueEditor: () => ({
    enabled: false,
    characters: [],
    blocks: [],
    isBusy: false,
    canUndo: false,
    canRedo: false,
    waitForIdle: async () => true,
  }),
}));

import ScriptLibraryPage from '@/app/(dashboard)/script-system/[projectId]/script/[libraryId]/page';

const plotPlan: StoryPlotPlan = {
  version: 2,
  entryPlotNodeId: 'Start',
  storyNodeOrder: ['LineStart', 'LineTalk', 'LineWatch', 'LineMerge'],
  nodes: [
    { id: 'Start', title: 'Storm shelter', storyNodeIds: ['LineStart'] },
    { id: 'Talk', title: 'A shared umbrella', storyNodeIds: ['LineTalk'] },
    { id: 'Watch', title: 'Quiet shelter', storyNodeIds: ['LineWatch'] },
    { id: 'Merge', title: 'The bus arrives', storyNodeIds: ['LineMerge'] },
  ],
  edges: [
    { fromPlotNodeId: 'Start', toPlotNodeId: 'Talk', optionText: 'Speak', optionIndex: 0 },
    { fromPlotNodeId: 'Start', toPlotNodeId: 'Watch', optionText: 'Wait', optionIndex: 1 },
    { fromPlotNodeId: 'Talk', toPlotNodeId: 'Merge', optionText: null, optionIndex: null },
    { fromPlotNodeId: 'Watch', toPlotNodeId: 'Merge', optionText: null, optionIndex: null },
  ],
};

function row(id: string, content: string): AssetRow {
  const labels = { start: 'LineStart', talk: 'LineTalk', watch: 'LineWatch', merge: 'LineMerge' };
  return { id, libraryId: 'lib', name: id, propertyValues: { label: labels[id] ?? '', type: '3', name: 'Narrator', content } };
}

function renderPage(plan = plotPlan, cacheRows = true) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(queryKeys.library('lib'), {
    id: 'lib', name: 'Rain', document_export_type: 'script', source_document_id: 'doc', plot_plan: plan,
  });
  client.setQueryData(queryKeys.librarySchema('lib'), {
    sections: [],
    properties: [
      { id: 'label-field', key: 'label', name: 'Story jump node', valueType: 'string', dataType: 'string', orderIndex: -1 },
      { id: 'type-field', key: 'type', name: 'Type', valueType: 'string', dataType: 'string', orderIndex: 0 },
      { id: 'name-field', key: 'name', name: 'Name', valueType: 'string', dataType: 'string', orderIndex: 1 },
      { id: 'content-field', key: 'content', name: 'Content', valueType: 'string', dataType: 'string', orderIndex: 2 },
    ],
  });
  if (cacheRows) client.setQueryData(queryKeys.libraryAssets('lib'), mockRows);
  client.setQueryData(queryKeys.documentState('doc'), { token: { epoch: 1, revision: 1 } });
  const view = render(<QueryClientProvider client={client}><ScriptLibraryPage /></QueryClientProvider>);
  return { ...view, client };
}

beforeEach(() => {
  mockSearchParams = new URLSearchParams('view=flow');
  mockRows = [
    row('start', 'Rain is falling.'), row('talk', 'TALK_BRANCH_DIALOGUE'),
    row('watch', 'WATCH_BRANCH_DIALOGUE'), row('merge', 'The bus stops.'),
  ];
  mockSummarize.mockReset();
  mockSummarize.mockResolvedValue({ titles: {} });
  window.localStorage.clear();
});

afterEach(cleanup);

it('waits for the first asset fetch without resetting graph state in a render loop', async () => {
  const { client } = renderPage(plotPlan, false);
  await waitFor(() => expect(document.querySelector('[data-flow-node-id="Watch"]')).not.toBeNull());
  client.clear();
});

it('reopens the saved branch graph after inserted dialogue made its row count stale', async () => {
  mockRows = [mockRows[0], row('inserted', 'New dialogue'), ...mockRows.slice(1)];
  const { client } = renderPage();
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(document.querySelector('[data-flow-node-id="Talk"]')).not.toBeNull();
  expect(document.querySelector('[data-flow-node-id="Watch"]')).not.toBeNull();
  expect(document.querySelector('[data-flow-node-id="Talk"]')?.getAttribute('data-flow-layer')).toBe('1');
  expect(document.querySelector('[data-flow-node-id="Watch"]')?.getAttribute('data-flow-layer')).toBe('1');
  client.clear();
});

it('keeps both branches and the selected chapter while row edits make the saved plan temporarily stale', async () => {
  const { client, rerender } = renderPage();
  await waitFor(() => expect(client.isFetching()).toBe(0));
  await waitFor(() => expect(document.querySelector('[data-flow-node-id="Watch"]')).not.toBeNull());
  fireEvent.click(document.querySelector('[data-flow-node-id="Watch"]')!);

  mockRows = [mockRows[0], row('inserted', 'New dialogue'), ...mockRows.slice(1)];
  await act(async () => {
    client.setQueryData(queryKeys.libraryAssets('lib'), mockRows);
    await new Promise(resolve => setTimeout(resolve, 0));
  });

  expect(document.querySelector('[data-flow-node-id="Talk"]')).not.toBeNull();
  expect(document.querySelector('[data-flow-node-id="Watch"]')).not.toBeNull();
  expect(document.querySelector('[data-flow-node-id="Talk"]')?.getAttribute('data-flow-layer')).toBe('1');
  expect(document.querySelector('[data-flow-node-id="Watch"]')?.getAttribute('data-flow-layer')).toBe('1');
  mockSearchParams = new URLSearchParams();
  rerender(<QueryClientProvider client={client}><ScriptLibraryPage /></QueryClientProvider>);
  expect(screen.getByText('WATCH_BRANCH_DIALOGUE')).not.toBeNull();
  expect(screen.queryByText('TALK_BRANCH_DIALOGUE')).toBeNull();
  client.clear();
});

it('updates AI chapter titles without resetting the selected branch', async () => {
  let resolveTitles: (result: { titles: Record<string, string> }) => void;
  mockSummarize.mockImplementation(() => new Promise(resolve => { resolveTitles = resolve; }));
  const plan = {
    ...plotPlan,
    nodes: plotPlan.nodes.map(node => node.id === 'Talk' ? { ...node, title: 'Plot 2' } : node),
  };
  const { client, rerender } = renderPage(plan);
  await waitFor(() => expect(client.isFetching()).toBe(0));
  await waitFor(() => expect(mockSummarize).toHaveBeenCalled());
  fireEvent.click(document.querySelector('[data-flow-node-id="Watch"]')!);

  await act(async () => { resolveTitles({ titles: { Talk: 'Sharing an umbrella' } }); });
  await waitFor(() => expect(document.querySelector('[data-flow-node-id="Talk"]')?.textContent).toContain('Sharing an umbrella'));
  mockSearchParams = new URLSearchParams();
  rerender(<QueryClientProvider client={client}><ScriptLibraryPage /></QueryClientProvider>);
  expect(screen.getByText('WATCH_BRANCH_DIALOGUE')).not.toBeNull();
  expect(screen.queryByText('TALK_BRANCH_DIALOGUE')).toBeNull();
  client.clear();
});

it('keeps legacy unlabeled rows in their branches when the saved plan has not changed after reordering', async () => {
  mockRows = mockRows.map(current => ({ ...current, propertyValues: { ...current.propertyValues, label: '' } }));
  const { client, rerender } = renderPage();
  await waitFor(() => expect(client.isFetching()).toBe(0));
  fireEvent.click(document.querySelector('[data-flow-node-id="Watch"]')!);
  mockRows = [mockRows[0], mockRows[2], mockRows[1], mockRows[3]];
  await act(async () => {
    client.setQueryData(queryKeys.libraryAssets('lib'), mockRows);
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  mockSearchParams = new URLSearchParams();
  rerender(<QueryClientProvider client={client}><ScriptLibraryPage /></QueryClientProvider>);
  expect(screen.getByText('WATCH_BRANCH_DIALOGUE')).not.toBeNull();
  expect(screen.queryByText('TALK_BRANCH_DIALOGUE')).toBeNull();
  client.clear();
});

it('applies cached AI titles to the current saved connections rather than restoring the old graph', async () => {
  mockSummarize.mockResolvedValue({ titles: { Talk: 'Sharing an umbrella' } });
  const plan = {
    ...plotPlan,
    nodes: plotPlan.nodes.map(node => node.id === 'Talk' ? { ...node, title: 'Plot 2' } : node),
  };
  const { client } = renderPage(plan);
  await waitFor(() => expect(document.querySelector('[data-flow-node-id="Talk"]')?.textContent)
    .toContain('Sharing an umbrella'));

  await act(async () => {
    client.setQueryData(queryKeys.library('lib'), {
      ...client.getQueryData<Record<string, unknown>>(queryKeys.library('lib')),
      plot_plan: {
        ...plan,
        edges: plan.edges.map(edge => edge.optionIndex === 0
          ? { ...edge, optionText: 'Offer an umbrella' } : edge),
      },
    });
    await new Promise(resolve => setTimeout(resolve, 0));
  });

  expect(document.querySelector('[data-flow-edge-label="Start-Talk-0"]')?.textContent)
    .toContain('Offer an umbrella');
  expect(document.querySelector('[data-flow-node-id="Talk"]')?.textContent).toContain('Sharing an umbrella');
  client.clear();
});
