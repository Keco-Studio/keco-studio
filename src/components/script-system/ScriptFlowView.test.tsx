/** @jest-environment jsdom */

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TextEncoder } from 'node:util';
import type { FlowGraph } from '@/lib/script-system/buildScriptFlowGraph';
import { copyRows } from '@/lib/script-system/flow-editing/clipboard';
import type { FlowRow } from '@/lib/script-system/flow-editing/model';
import { projectFlowNodePresentations, ScriptFlowView } from './ScriptFlowView';

const graph: FlowGraph = {
  nodes: [
    { id: 'Start', label: 'Arrival', rowIndex: 0, rowIndexes: [0] },
    { id: 'Scene', label: 'Moonlit dock', rowIndex: 1, rowIndexes: [1] },
    { id: 'Story', label: 'The warning', rowIndex: 2, rowIndexes: [2] },
    { id: 'Choice', label: 'Choose a route', rowIndex: 3, rowIndexes: [3] },
    { id: 'Result', label: 'Take the ferry', rowIndex: 4, rowIndexes: [4] },
    { id: 'End', label: 'Safe harbor', rowIndex: 5, rowIndexes: [5] },
  ],
  edges: [
    { from: 'Start', to: 'Scene' },
    { from: 'Scene', to: 'Story' },
    { from: 'Story', to: 'Choice' },
    { from: 'Choice', to: 'Result', optionIndex: 0, optionText: 'Take the ferry' },
    { from: 'Result', to: 'End' },
  ],
};

const rows: FlowRow[] = [
  { id: 'r-start', values: { Label: 'Start', Type: '3', Content: 'Rain needles the harbor.' } },
  { id: 'r-scene', values: { Label: 'Dock', Type: '4', Content: 'Moonlit dock' } },
  { id: 'r-story', values: { Type: '1', Name: 'Mara', Content: 'Do not miss the last ferry.' } },
  {
    id: 'r-choice',
    values: {
      Type: '2', Name: 'Ivo', Content: 'Which way?',
      Option0: 'Take the ferry', Option0_Next: 'Ferry',
      Option1: 'Walk the cliffs', Option1_Next: 'MissingCliffs',
    },
  },
  { id: 'r-result', values: { Label: 'Ferry', Type: '3', Content: 'The ferryman nods.' } },
  { id: 'r-end', values: { Label: 'Harbor', Type: '3', Content: 'Dawn breaks.', Commands: 'End' } },
];

const snapshot = {
  rows,
  fingerprint: 'a'.repeat(32),
  canEdit: true,
  diagnostics: [{
    rowId: 'r-choice',
    field: 'Option1_Next',
    code: 'MISSING_TARGET',
    message: 'Target is missing or ambiguous: MissingCliffs',
  }],
};

const originalFetch = globalThis.fetch;
const originalTextEncoder = globalThis.TextEncoder;

function response(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as Response;
}

function renderView(overrides: Partial<React.ComponentProps<typeof ScriptFlowView>> = {}) {
  return render(
    <ScriptFlowView
      graph={graph}
      rows={rows}
      selectedNodeId="Start"
      onSelectNode={() => undefined}
      onFocusDialogue={() => undefined}
      projectId="project-1"
      libraryId="script-1"
      beforeOpen={async () => true}
      onSaved={() => undefined}
      {...overrides}
    />,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(globalThis, 'TextEncoder', {
    configurable: true,
    writable: true,
    value: TextEncoder,
  });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: jest.fn(async () => response(snapshot)),
  });
});

afterEach(() => {
  cleanup();
  Object.defineProperty(globalThis, 'TextEncoder', {
    configurable: true,
    writable: true,
    value: originalTextEncoder,
  });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: originalFetch,
  });
});

describe('ScriptFlowView', () => {
  it('keeps a first-node choice semantic while marking it as the entry', () => {
    const entryChoiceGraph: FlowGraph = {
      nodes: [{ id: 'EntryChoice', label: 'Choose', rowIndex: 0, rowIndexes: [0] }],
      edges: [],
    };
    const entryChoiceRows: FlowRow[] = [{
      id: 'entry-choice',
      values: { Type: '2', Content: 'Choose now', Option0: 'Wait', Option0_Next: 'Missing' },
    }];

    expect(projectFlowNodePresentations(entryChoiceGraph, entryChoiceRows).EntryChoice)
      .toEqual(expect.objectContaining({
        kind: 'choice',
        eyebrow: 'Start · Choice',
        warning: 'missing-target',
      }));
  });

  it('keeps a terminal option destination as a result instead of inferring End', () => {
    const terminalResultGraph: FlowGraph = {
      nodes: [
        { id: 'Entry', label: 'Choose', rowIndex: 0, rowIndexes: [0] },
        { id: 'Result', label: 'Outcome', rowIndex: 1, rowIndexes: [1] },
      ],
      edges: [{ from: 'Entry', to: 'Result', optionIndex: 0, optionText: 'Continue' }],
    };
    const terminalResultRows: FlowRow[] = [
      { id: 'entry', values: { Option0: 'Continue', Option0_Next: 'Outcome' } },
      { id: 'result', values: { Label: 'Outcome', Content: 'The consequence lands.' } },
    ];

    expect(projectFlowNodePresentations(terminalResultGraph, terminalResultRows).Result.kind)
      .toBe('result');
  });

  it('recognizes an authoritative End command before topology fallback', () => {
    const explicitEndGraph: FlowGraph = {
      nodes: [
        { id: 'ExplicitEnd', label: 'Stop', rowIndex: 0, rowIndexes: [0] },
        { id: 'TopologyOnly', label: 'Unreachable', rowIndex: 1, rowIndexes: [1] },
      ],
      edges: [{ from: 'ExplicitEnd', to: 'TopologyOnly' }],
    };
    const explicitEndRows: FlowRow[] = [
      { id: 'explicit-end', values: { Content: 'Stop here.', Commands: 'Score +1; End' } },
      { id: 'topology-only', values: { Content: 'Should not define the first card.' } },
    ];

    expect(projectFlowNodePresentations(explicitEndGraph, explicitEndRows).ExplicitEnd.kind)
      .toBe('end');
  });

  it('projects production rows into scene, story, choice, result, start, and end cards', () => {
    renderView({ projectId: undefined });

    for (const kind of ['scene', 'story', 'choice', 'result', 'start', 'end']) {
      expect(document.querySelector(`[data-flow-card-kind="${kind}"]`)).not.toBeNull();
    }
    expect(document.querySelector('[data-flow-card-kind="choice"]')?.textContent)
      .toContain('Take the ferry');
  });

  it('marks an unresolved production option with the missing-target warning', () => {
    renderView({ projectId: undefined });

    const warning = document.querySelector('[data-flow-warning="missing-target"]');
    expect(warning).not.toBeNull();
    expect(warning?.textContent).toContain('Missing target');
  });

  it('offers bottom-corner zoom controls and selects a node from the keyboard', async () => {
    const onSelectNode = jest.fn();
    renderView({ onSelectNode });
    await screen.findByText('1 flow issue');

    const viewport = document.querySelector('[data-flow-scale-viewport="true"]');
    expect(viewport?.getAttribute('data-flow-scale')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(viewport?.getAttribute('data-flow-scale')).toBe('1.1');
    fireEvent.click(screen.getByRole('button', { name: 'Fit flow to view' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));

    const story = document.querySelector('[data-flow-node-id="Story"]');
    expect(story).not.toBeNull();
    story?.dispatchEvent(new FocusEvent('focus'));
    fireEvent.keyDown(story!, { key: 'Enter' });
    expect(onSelectNode).toHaveBeenCalledWith('Story');
  });

  it('edits an option through the production flow endpoint contract', async () => {
    const editableRows = rows.map((row) => row.id === 'r-choice'
      ? {
        ...row,
        values: { ...row.values, Option1_Next: 'Ferry' },
      }
      : row);
    const fetchMock = jest.fn(async (_input: RequestInfo | URL, init?: RequestInit) => (
      response(init?.method === 'POST' ? {} : {
        ...snapshot,
        rows: editableRows,
        diagnostics: [],
      })
    ));
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: fetchMock,
    });
    renderView({ selectedNodeId: 'Choice' });
    await screen.findByText('Flow checks passed');

    fireEvent.contextMenu(document.querySelector('[data-flow-node-id="Choice"]')!, {
      clientX: 24,
      clientY: 32,
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Node properties' }));
    const option = await screen.findByLabelText('Option text');
    fireEvent.change(option, { target: { value: 'Board the ferry' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save flow' }));

    await waitFor(() => {
      const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
      expect(post).toBeDefined();
      expect(JSON.parse(String(post?.[1]?.body))).toEqual(expect.objectContaining({
        expectedFingerprint: snapshot.fingerprint,
        edits: [expect.objectContaining({
          type: 'option',
          rowId: 'r-choice',
          optionIndex: 0,
          text: 'Board the ferry',
        })],
      }));
    });
  });

  it('flushes before requesting the stable source row in Dialogue', async () => {
    const beforeOpen = jest.fn(async () => true);
    const onFocusDialogue = jest.fn<(rowId: string) => void>();
    renderView({ selectedNodeId: 'Story', beforeOpen, onFocusDialogue });
    await screen.findByText('1 flow issue');

    fireEvent.contextMenu(document.querySelector('[data-flow-node-id="Story"]')!, {
      clientX: 24,
      clientY: 32,
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit source dialogue' }));

    await waitFor(() => expect(onFocusDialogue).toHaveBeenCalledWith('r-story'));
    expect(beforeOpen).toHaveBeenCalledTimes(1);
    expect(beforeOpen.mock.invocationCallOrder[0])
      .toBeLessThan(onFocusDialogue.mock.invocationCallOrder[0]);
  });

  it('keeps source navigation but hides mutation actions when diagnostics disable editing', async () => {
    renderView({ selectedNodeId: 'Choice' });
    await screen.findByText('1 flow issue');

    fireEvent.contextMenu(document.querySelector('[data-flow-node-id="Choice"]')!, {
      clientX: 24,
      clientY: 32,
    });

    expect(await screen.findByRole('menuitem', { name: 'Edit source dialogue' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Node properties' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Duplicate Script…' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Paste nodes' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Duplicate nodes' })).toBeNull();
  });

  it('blocks native paste mutations when diagnostics disable editing', async () => {
    const beforeOpen = jest.fn(async () => true);
    const fetchMock = globalThis.fetch as jest.MockedFunction<typeof fetch>;
    renderView({ beforeOpen });
    await screen.findByText('1 flow issue');
    const fragment = copyRows(
      'project-1',
      'script-1',
      [{ id: 'copy-row', values: { Type: '1', Content: 'Copy me' } }],
      ['copy-row'],
    );
    const surface = screen.getByRole('status').closest<HTMLElement>('[tabindex="0"]');
    expect(surface).not.toBeNull();

    await act(async () => {
      fireEvent.paste(surface!, {
        clipboardData: {
          getData: (type: string) => type === 'application/x-keco-script'
            ? JSON.stringify(fragment)
            : '',
        },
      });
      await Promise.resolve();
    });

    expect(beforeOpen).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
  });

  it('keeps preview graphs read-only instead of opening persisted editor actions', () => {
    renderView({ previewNodeIds: ['Result'] });

    fireEvent.contextMenu(document.querySelector('[data-flow-node-id="Story"]')!);
    expect(screen.queryByRole('menu', { name: 'Node actions' })).toBeNull();
    expect(screen.getByText('Preview')).toBeTruthy();
  });

  it('keeps an explicit agent preview read-only even when it creates no nodes', () => {
    renderView({ previewNodeIds: [], readOnly: true });

    fireEvent.contextMenu(document.querySelector('[data-flow-node-id="Story"]')!);
    expect(screen.queryByRole('menu', { name: 'Node actions' })).toBeNull();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
