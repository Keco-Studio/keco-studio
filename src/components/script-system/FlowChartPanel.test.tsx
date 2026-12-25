import { describe, expect, it, jest } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';
import type { FlowGraph } from '@/lib/script-system/buildScriptFlowGraph';

jest.mock('./ScriptSplitView.module.css', () => ({}));
jest.mock('@/components/shared/PanelHeader.module.css', () => ({
  header: 'header',
  identity: 'identity',
  titleGroup: 'titleGroup',
  title: 'title',
  subtitle: 'subtitle',
  actions: 'actions',
  iconButton: 'iconButton',
  iconButtonActive: 'iconButtonActive',
}));
jest.mock('@/assets/images/add.svg', () => 'add.svg', { virtual: true });
jest.mock('@/assets/images/close.svg', () => 'close.svg', { virtual: true });
jest.mock('next/image', () => {
  const React = require('react') as typeof import('react');
  function MockNextImage({
    src,
    alt,
    ...props
  }: {
    src: string;
    alt: string;
    [key: string]: unknown;
  }) {
    return React.createElement('img', { ...props, src, alt });
  }
  return MockNextImage;
});

import {
  calculateFitScale,
  clampFlowScale,
  FlowChartPanel,
  MAX_FLOW_SCALE,
  MIN_FLOW_SCALE,
} from './FlowChartPanel';

describe('FlowChartPanel', () => {
  it('keeps sibling branches on the same layer when one branch jumps back', () => {
    const graph: FlowGraph = {
      nodes: ['Start', 'A', 'B', 'End'].map((id, index) => ({
        id, label: id, rowIndex: index, rowIndexes: [index],
      })),
      edges: [
        { from: 'Start', to: 'A', optionIndex: 0, optionText: 'Retry' },
        { from: 'Start', to: 'B', optionIndex: 1, optionText: 'Continue' },
        { from: 'A', to: 'Start' },
        { from: 'B', to: 'End' },
      ],
    };
    const markup = renderToStaticMarkup(
      <FlowChartPanel graph={graph} selectedPlotNodeId="Start" onSelectPlotNode={() => {}} />,
    );

    expect(markup).toMatch(/data-flow-node-id="A"[^>]*data-flow-layer="1"/);
    expect(markup).toMatch(/data-flow-node-id="B"[^>]*data-flow-layer="1"/);
    expect(markup).toMatch(/data-flow-node-id="End"[^>]*data-flow-layer="2"/);
    expect(markup).toContain('data-flow-route="feedback"');
  });

  it('separates choices sharing a destination and routes the reported script cycle outside nodes', () => {
    const graph: FlowGraph = {
      nodes: ['Start', 'O1', 'O1A', 'O1B', 'O2'].map((id, index) => ({
        id, label: id, rowIndex: index, rowIndexes: [index],
      })),
      edges: [
        { from: 'Start', to: 'O2', optionText: 'Start a conversation', optionIndex: 0 },
        { from: 'Start', to: 'O2', optionText: 'Watch silently', optionIndex: 1 },
        { from: 'O1', to: 'O1A', optionText: 'Offer an umbrella', optionIndex: 0 },
        { from: 'O1', to: 'O1B', optionText: 'Offer reassurance', optionIndex: 1 },
        { from: 'O1B', to: 'O1' },
        { from: 'O2', to: 'O1B' },
      ],
    };
    const markup = renderToStaticMarkup(
      <FlowChartPanel graph={graph} selectedPlotNodeId="Start" onSelectPlotNode={() => {}} />,
    );
    const choices = [...markup.matchAll(/<g><path d="([^"]+)"[^>]*><\/path><text x="([^"]+)"[^>]*data-flow-edge-label="Start-O2-\d"/g)];

    expect(choices).toHaveLength(2);
    expect(choices[0][1]).not.toBe(choices[1][1]);
    expect(choices[0][2]).not.toBe(choices[1][2]);
    expect(markup).toContain('data-flow-route="feedback"');
    expect(markup.match(/data-flow-node-id=/g)).toHaveLength(5);
    expect(markup.match(/<path\b/g)).toHaveLength(6);
    expect(graph.edges[0].to).toBe('O2');
    expect(graph.edges[1].to).toBe('O2');
  });

  it('does not bundle a feedback edge into a forward merge trunk', () => {
    const graph: FlowGraph = {
      nodes: ['Start', 'A', 'B'].map((id, index) => ({
        id, label: id, rowIndex: index, rowIndexes: [index],
      })),
      edges: [
        { from: 'Start', to: 'A' },
        { from: 'A', to: 'B' },
        { from: 'B', to: 'A' },
      ],
    };
    const markup = renderToStaticMarkup(
      <FlowChartPanel graph={graph} selectedPlotNodeId="Start" onSelectPlotNode={() => {}} />,
    );

    expect(markup).toContain('data-flow-route="feedback"');
    expect(markup).not.toContain('data-flow-merge-target="A"');
  });

  it.each([
    { name: 'self loops', from: 'Start', to: 'Start', ordinary: [] },
    { name: 'feedback choices', from: 'End', to: 'Start', ordinary: [{ from: 'Start', to: 'End' }] },
    { name: 'choices skipping a layer', from: 'Start', to: 'End', ordinary: [{ from: 'Start', to: 'Middle' }, { from: 'Middle', to: 'End' }] },
  ])('keeps parallel $name visually distinct', ({ from, to, ordinary }) => {
    const graph: FlowGraph = {
      nodes: ['Start', 'Middle', 'End'].map((id, index) => ({
        id, label: id, rowIndex: index, rowIndexes: [index],
      })),
      edges: [
        ...ordinary,
        { from, to, optionIndex: 0, optionText: 'First' },
        { from, to, optionIndex: 1, optionText: 'Second' },
      ],
    };
    const markup = renderToStaticMarkup(
      <FlowChartPanel graph={graph} selectedPlotNodeId="Start" onSelectPlotNode={() => {}} />,
    );
    const choices = [...markup.matchAll(/<g><path d="([^"]+)"[^>]*><\/path><text x="([^"]+)"/g)];

    expect(choices).toHaveLength(2);
    expect(choices[0][1]).not.toBe(choices[1][1]);
    expect(choices[0][2]).not.toBe(choices[1][2]);
  });

  it('reserves sibling and canvas space for parallel self loops and their labels', () => {
    const graph: FlowGraph = {
      nodes: ['Start', 'A', 'B'].map((id, index) => ({
        id, label: id, rowIndex: index, rowIndexes: [index],
      })),
      edges: [
        { from: 'Start', to: 'A' },
        { from: 'Start', to: 'B' },
        { from: 'A', to: 'A', optionIndex: 0, optionText: 'Try another approach' },
        { from: 'A', to: 'A', optionIndex: 1, optionText: 'Keep the current choice' },
      ],
    };
    const markup = renderToStaticMarkup(
      <FlowChartPanel graph={graph} selectedPlotNodeId="Start" onSelectPlotNode={() => {}} />,
    );
    const siblingX = Number(markup.match(/data-flow-node-id="B"[^>]*transform="translate\(([^,]+),/)![1]);
    const canvasWidth = Number(markup.match(/<svg[^>]*width="([^"]+)"/)![1]);
    const labels = [...markup.matchAll(/<text x="([^"]+)"[^>]*data-flow-edge-label="A-A-\d"/g)];

    expect(labels).toHaveLength(2);
    for (const label of labels) {
      const labelX = Number(label[1]);
      expect(labelX - 44).toBeGreaterThanOrEqual(0);
      expect(labelX + 44).toBeLessThan(siblingX);
      expect(labelX + 44).toBeLessThanOrEqual(canvasWidth);
    }
  });

  it('routes a self loop outside its node so the fill does not hide the edge', () => {
    const markup = renderToStaticMarkup(<FlowChartPanel graph={{ nodes: [{ id: 'A', label: 'Again', rowIndex: 0, rowIndexes: [0] }], edges: [{ from: 'A', to: 'A' }] }} selectedPlotNodeId="A" onSelectPlotNode={() => {}} />);
    expect(markup).toContain('data-flow-route="loop"');
  });
  it('supports a workspace title and a read-only structure-reference label', () => {
    const markup = renderToStaticMarkup(
      <FlowChartPanel
        graph={{
          nodes: [{ id: 'Start', label: 'Opening', rowIndex: 0, rowIndexes: [0] }],
          edges: [],
        }}
        title="Branch Structure"
        referenceLabel="Two Branches Rejoin"
        readOnly
        selectedPlotNodeId="Start"
        onSelectPlotNode={() => undefined}
      />,
    );

    expect(markup).toContain('Branch Structure');
    expect(markup).toContain('Reference: Two Branches Rejoin');
    expect(markup).not.toContain('role="button"');
  });

  it('fits wide canvases without enlarging compact branch trees', () => {
    expect(calculateFitScale(500, 1000)).toBe(0.5);
    expect(calculateFitScale(1200, 600)).toBe(1);
    expect(calculateFitScale(900, 600)).toBe(1);
    expect(calculateFitScale(3000, 600)).toBe(1);
    expect(calculateFitScale(0, 600)).toBe(1);
  });

  it('clamps manual zoom to usable bounds', () => {
    expect(clampFlowScale(0.01)).toBe(MIN_FLOW_SCALE);
    expect(clampFlowScale(5)).toBe(MAX_FLOW_SCALE);
    expect(clampFlowScale(0.75)).toBe(0.75);
  });

  it('renders only plot nodes and places option text on edges', () => {
    const graph: FlowGraph = {
      nodes: [
        { id: 'Start', label: 'Opening', rowIndex: 0, rowIndexes: [0] },
        { id: 'Stable', label: 'Stable route', rowIndex: 1, rowIndexes: [1] },
        { id: 'Loyal', label: 'Loyal route', rowIndex: 2, rowIndexes: [2] },
      ],
      edges: [
        { from: 'Start', to: 'Stable', optionIndex: 0, optionText: 'Fortify' },
        { from: 'Start', to: 'Loyal', optionIndex: 1, optionText: 'Answer the empress' },
      ],
    };

    const markup = renderToStaticMarkup(
      <FlowChartPanel
        graph={graph}
        selectedPlotNodeId="Start"
        onSelectPlotNode={() => undefined}
      />
    );

    expect(markup.match(/role="button"/g)).toHaveLength(3);
    expect(markup).toContain('Fortify');
    expect(markup).toContain('Answer the empress');
    expect(markup).not.toContain('Option0');
    expect(markup).toContain('data-flow-scale-viewport="true"');
    expect(markup).not.toContain('data-flow-centered');
    expect(markup).toContain('data-flow-edge-label=');
  });

  it('shows the choice beat on edges, not A\u9009\u9879 wrappers', () => {
    const markup = renderToStaticMarkup(
      <FlowChartPanel
        graph={{
          nodes: [
            { id: 'Store', label: '\u51cc\u6668\u65e0\u4eba\u4fbf\u5229\u5e97', rowIndex: 0, rowIndexes: [0] },
            { id: 'Talk', label: '\u96e8\u4e2d\u8be2\u95ee', rowIndex: 1, rowIndexes: [1] },
          ],
          edges: [{
            from: 'Store',
            to: 'Talk',
            optionIndex: 0,
            optionText: 'A\u9009\u9879（\u4e3b\u52a8\u642d\u8bdd）',
          }],
        }}
        selectedPlotNodeId="Store"
        onSelectPlotNode={() => undefined}
      />
    );

    expect(markup).toContain('\u4e3b\u52a8\u642d\u8bdd');
    expect(markup).not.toContain('A\u9009\u9879');
  });

  it('keeps placeholder chapter names visible until they are replaced', () => {
    const markup = renderToStaticMarkup(
      <FlowChartPanel
        graph={{
          nodes: [
            { id: 'Start', label: '\u4eba\u7269\u4ecb\u7ecd', rowIndex: 0, rowIndexes: [0] },
            { id: 'Talk', label: '\u5267\u60c5 3', rowIndex: 1, rowIndexes: [1] },
          ],
          edges: [{ from: 'Start', to: 'Talk', optionText: '\u4e3b\u52a8\u642d\u8bdd', optionIndex: 0 }],
        }}
        selectedPlotNodeId="Talk"
        onSelectPlotNode={() => undefined}
      />
    );

    expect(markup).toContain('\u4eba\u7269\u4ecb\u7ecd');
    expect(markup).toContain('\u4e3b\u52a8\u642d\u8bdd');
    expect(markup).toContain('\u5267\u60c5 3');
  });

  it('wraps long option labels onto multiple tspans', () => {
    const graph: FlowGraph = {
      nodes: [
        { id: 'Start', label: 'Opening', rowIndex: 0, rowIndexes: [0] },
        { id: 'A', label: 'Branch A', rowIndex: 1, rowIndexes: [1] },
      ],
      edges: [
        {
          from: 'Start',
          to: 'A',
          optionIndex: 0,
          optionText: 'This is a very long branch option label for wrapping',
        },
      ],
    };

    const markup = renderToStaticMarkup(
      <FlowChartPanel
        graph={graph}
        selectedPlotNodeId="Start"
        onSelectPlotNode={() => undefined}
      />
    );

    expect(markup.match(/<tspan\b/g)?.length ?? 0).toBeGreaterThan(1);
  });

  it('places a merge below the deepest branch and bundles its incoming trunk', () => {
    const graph: FlowGraph = {
      nodes: [
        { id: 'Start', label: 'title', rowIndex: 0, rowIndexes: [0] },
        { id: 'Active', label: 'Start conversation', rowIndex: 1, rowIndexes: [1] },
        { id: 'Silent', label: 'Stay silent', rowIndex: 2, rowIndexes: [2] },
        { id: 'Water', label: 'Offer water', rowIndex: 3, rowIndexes: [3] },
        { id: 'Comfort', label: 'Comfort with words', rowIndex: 4, rowIndexes: [4] },
        { id: 'Merge', label: 'Merge', rowIndex: 5, rowIndexes: [5] },
      ],
      edges: [
        { from: 'Start', to: 'Active', optionIndex: 0, optionText: 'Start conversation' },
        { from: 'Start', to: 'Silent', optionIndex: 1, optionText: 'Stay silent' },
        { from: 'Active', to: 'Water', optionIndex: 0, optionText: 'Offer water' },
        { from: 'Active', to: 'Comfort', optionIndex: 1, optionText: 'Comfort with words' },
        { from: 'Silent', to: 'Merge' },
        { from: 'Water', to: 'Merge' },
        { from: 'Comfort', to: 'Merge' },
      ],
    };

    const markup = renderToStaticMarkup(
      <FlowChartPanel
        graph={graph}
        selectedPlotNodeId="Start"
        onSelectPlotNode={() => undefined}
      />
    );

    expect(markup).toMatch(/data-flow-node-id="Silent"[^>]*data-flow-layer="1"/);
    expect(markup).toMatch(/data-flow-node-id="Merge"[^>]*data-flow-layer="3"/);
    expect(markup.match(/data-flow-merge-target="Merge"/g)).toHaveLength(1);
    expect(markup.match(/data-flow-merge-trunk="Merge"/g)).toHaveLength(1);
    expect(markup).toMatch(/data-flow-merge-branch-from="Silent"[^>]*data-flow-route="outer"/);
    expect(markup).toMatch(/data-flow-merge-branch-from="Water"[^>]*data-flow-route="direct"/);
    const silentPath = markup.match(/<path[^>]*data-flow-merge-branch-from="Silent"[^>]*>/)?.[0] ?? '';
    expect(silentPath).not.toContain(' L ');
    expect(markup).toContain('width="576"');
    expect(silentPath).toContain('552');
  });

  it('marks pending nodes and their connecting edges as a preview', () => {
    const graph: FlowGraph = {
      nodes: [
        { id: 'Prologue', label: 'Prologue', rowIndex: 0, rowIndexes: [] },
        { id: 'Opening', label: 'Character intro', rowIndex: 0, rowIndexes: [0] },
      ],
      edges: [{ from: 'Prologue', to: 'Opening' }],
    };

    const markup = renderToStaticMarkup(
      <FlowChartPanel
        graph={graph}
        selectedPlotNodeId="Opening"
        previewNodeIds={['Prologue']}
        onSelectPlotNode={() => undefined}
      />
    );

    expect(markup).toContain('data-flow-preview-node="true"');
    expect(markup).toContain('data-flow-preview-edge="true"');
    expect(markup).toContain('Preview');
  });

});
