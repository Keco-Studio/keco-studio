/** @jest-environment jsdom */

import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { FlowGraph } from '@/lib/script-system/buildScriptFlowGraph';
import type { FlowRow } from '@/lib/script-system/flow-editing/model';
import { ScriptFlowView } from './ScriptFlowView';

const graph: FlowGraph = {
  nodes: [
    { id: 'Start', label: 'Arrival', rowIndex: 0, rowIndexes: [0] },
    { id: 'Ending', label: 'Safe harbor', rowIndex: 1, rowIndexes: [1] },
  ],
  edges: [{ from: 'Start', to: 'Ending', optionIndex: 0, optionText: 'Take the ferry' }],
};

const rows: FlowRow[] = [
  { id: 'start-row', values: { Label: 'Arrival', Content: 'The ferry arrives.' } },
  { id: 'end-row', values: { Label: 'Safe harbor', Content: 'Dawn breaks.' } },
];

function renderView(overrides: Partial<React.ComponentProps<typeof ScriptFlowView>> = {}) {
  return render(
    <ScriptFlowView
      graph={graph}
      rows={rows}
      selectedNodeId="Start"
      onSelectNode={() => undefined}
      projectId="project-1"
      libraryId="script-1"
      beforeOpen={async () => true}
      onSaved={() => undefined}
      {...overrides}
    />,
  );
}

afterEach(cleanup);

describe('ScriptFlowView', () => {
  it('renders the original compact top-down branch tree', () => {
    renderView();

    expect(document.querySelector('[data-flow-route="direct"]')).not.toBeNull();
    expect(document.querySelector('[data-flow-node-id="Start"] rect')?.getAttribute('height'))
      .toBe('48');
    expect(document.querySelector('[data-flow-card-kind]')).toBeNull();
    expect(document.querySelector('[aria-label="Flow zoom controls"]')).toBeNull();
    expect(document.querySelector('[role="status"]')).toBeNull();
  });

  it('selects a tree node from the keyboard', () => {
    const onSelectNode = jest.fn();
    renderView({ onSelectNode });

    const ending = document.querySelector('[data-flow-node-id="Ending"]');
    expect(ending).not.toBeNull();
    fireEvent.keyDown(ending!, { key: 'Enter' });

    expect(onSelectNode).toHaveBeenCalledWith('Ending');
  });

  it('keeps agent previews read-only', () => {
    renderView({ readOnly: true, previewNodeIds: ['Ending'] });

    expect(document.querySelector('[data-flow-node-id="Start"]')?.getAttribute('role')).toBeNull();
    expect(document.body.textContent).toContain('Reference: Agent preview');
    expect(document.body.textContent).toContain('Preview');
  });
});
