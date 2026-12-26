import { describe, expect, it } from '@jest/globals';
import { buildPersistedPlotGraph } from './buildPersistedPlotGraph';

describe('persisted plot graph row mapping', () => {
  const branches = {
    version: 2,
    entryPlotNodeId: 'Start',
    storyNodeOrder: ['LineStart', 'LineTalk', 'LineWatch', 'LineMerge'],
    nodes: [
      { id: 'Start', title: 'Shelter', storyNodeIds: ['LineStart'] },
      { id: 'Talk', title: 'Umbrella', storyNodeIds: ['LineTalk'] },
      { id: 'Watch', title: 'Silence', storyNodeIds: ['LineWatch'] },
      { id: 'Merge', title: 'Bus', storyNodeIds: ['LineMerge'] },
    ],
    edges: [
      { fromPlotNodeId: 'Start', toPlotNodeId: 'Talk', optionText: 'Speak', optionIndex: 0 },
      { fromPlotNodeId: 'Start', toPlotNodeId: 'Watch', optionText: 'Wait', optionIndex: 1 },
      { fromPlotNodeId: 'Talk', toPlotNodeId: 'Merge', optionText: null, optionIndex: null },
      { fromPlotNodeId: 'Watch', toPlotNodeId: 'Merge', optionText: null, optionIndex: null },
    ],
  };

  it('recovers saved branches after insertion using surviving story labels instead of stale row indexes', () => {
    const graph = buildPersistedPlotGraph(branches, 5, [
      { Label: 'LineStart' }, { Label: 'LineTalk' }, { Label: '' },
      { Label: 'LineWatch' }, { Label: 'LineMerge' },
    ]);
    expect(graph?.nodes.map(node => [node.id, node.rowIndexes])).toEqual([
      ['Start', [0]], ['Talk', [1, 2]], ['Watch', [3]], ['Merge', [4]],
    ]);
    expect(graph?.edges).toEqual([
      { from: 'Start', to: 'Talk', optionText: 'Speak', optionIndex: 0 },
      { from: 'Start', to: 'Watch', optionText: 'Wait', optionIndex: 1 },
      { from: 'Talk', to: 'Merge' }, { from: 'Watch', to: 'Merge' },
    ]);
  });

  it('maps reordered rows by their story labels even when the row count did not change', () => {
    const graph = buildPersistedPlotGraph(branches, 4, [
      { Label: 'LineStart' }, { Label: 'LineWatch' }, { Label: 'LineTalk' }, { Label: 'LineMerge' },
    ]);
    expect(graph?.nodes.map(node => [node.id, node.rowIndexes])).toEqual([
      ['Start', [0]], ['Talk', [2]], ['Watch', [1]], ['Merge', [3]],
    ]);
  });

  it('does not guess saved memberships when a stale plan has no surviving row labels', () => {
    expect(buildPersistedPlotGraph(branches, 5, Array.from({ length: 5 }, () => ({ Label: '' }))))
      .toBeUndefined();
  });

  it('keeps positional saved memberships when only some legacy rows have labels', () => {
    const graph = buildPersistedPlotGraph(branches, 4, [
      { Label: 'LineStart' }, { Label: '' }, { Label: '' }, { Label: '' },
    ]);
    expect(graph?.nodes.map(node => [node.id, node.rowIndexes])).toEqual([
      ['Start', [0]], ['Talk', [1]], ['Watch', [2]], ['Merge', [3]],
    ]);
  });

  it('rejects an ambiguous stale mapping instead of folding unlabeled branches into the entry', () => {
    expect(buildPersistedPlotGraph(branches, 5, [
      { Label: 'LineStart' }, { Label: '' }, { Label: '' }, { Label: '' }, { Label: '' },
    ])).toBeUndefined();
  });

  it('does not discard a valid saved graph when legacy row labels are duplicated', () => {
    const graph = buildPersistedPlotGraph(branches, 4, [
      { Label: 'LineStart' }, { Label: 'LineTalk' }, { Label: 'LineTalk' }, { Label: 'LineMerge' },
    ]);
    expect(graph?.nodes.map(node => [node.id, node.rowIndexes])).toEqual([
      ['Start', [0]], ['Talk', [1]], ['Watch', [2]], ['Merge', [3]],
    ]);
  });

  it('maps plot memberships through canonical story row order', () => {
    const graph = buildPersistedPlotGraph({
      version: 2,
      entryPlotNodeId: 'RightPlot',
      storyNodeOrder: ['LeftStory', 'RightStory'],
      nodes: [
        { id: 'RightPlot', title: 'Right plot', storyNodeIds: ['RightStory'] },
        { id: 'LeftPlot', title: 'Left plot', storyNodeIds: ['LeftStory'] },
      ],
      edges: [{
        fromPlotNodeId: 'RightPlot',
        toPlotNodeId: 'LeftPlot',
        optionText: null,
        optionIndex: null,
      }],
    }, 2);

    expect(graph?.nodes).toEqual([
      { id: 'RightPlot', label: 'Right plot', rowIndex: 1, rowIndexes: [1] },
      { id: 'LeftPlot', label: 'Left plot', rowIndex: 0, rowIndexes: [0] },
    ]);
  });

  it('keeps disconnected persisted Plot nodes visible with their titles', () => {
    const graph = buildPersistedPlotGraph({
      version: 2,
      entryPlotNodeId: 'FinalMerge',
      storyNodeOrder: ['Node104', 'Node105', 'Node109'],
      nodes: [
        {
          id: 'FinalMerge',
          title: 'Final merge',
          storyNodeIds: ['Node104', 'Node105'],
        },
        { id: 'CurtainCall', title: 'Curtain call', storyNodeIds: ['Node109'] },
      ],
      edges: [],
    }, 3);

    expect(graph?.nodes).toEqual([
      {
        id: 'FinalMerge', label: 'Final merge', rowIndex: 0, rowIndexes: [0, 1],
      },
      {
        id: 'CurtainCall', label: 'Curtain call', rowIndex: 2, rowIndexes: [2],
      },
    ]);
  });

  it('coalesces legacy adjacent Plot fragments with the same visible title', () => {
    const graph = buildPersistedPlotGraph({
      version: 2,
      entryPlotNodeId: 'Prologue',
      storyNodeOrder: ['Prologue', 'Node1', 'Node2'],
      nodes: [
        { id: 'Prologue', title: 'Prologue', storyNodeIds: ['Prologue'] },
        { id: 'Node1', title: 'Plot 1', storyNodeIds: ['Node1'] },
        { id: 'Node2', title: 'Plot 1', storyNodeIds: ['Node2'] },
      ],
      edges: [
        {
          fromPlotNodeId: 'Prologue', toPlotNodeId: 'Node1',
          optionText: null, optionIndex: null,
        },
        {
          fromPlotNodeId: 'Node1', toPlotNodeId: 'Node2',
          optionText: null, optionIndex: null,
        },
      ],
    }, 3);

    expect(graph).toEqual({
      nodes: [
        { id: 'Prologue', label: 'Prologue', rowIndex: 0, rowIndexes: [0] },
        { id: 'Node1', label: 'Plot 1', rowIndex: 1, rowIndexes: [1, 2] },
      ],
      edges: [{ from: 'Prologue', to: 'Node1' }],
    });
  });

  it('rejects invalid metadata and a stale row count', () => {
    expect(buildPersistedPlotGraph({ version: 1, nodes: [] } as never, 7)).toBeUndefined();
    expect(buildPersistedPlotGraph({
      version: 2,
      entryPlotNodeId: 'Only',
      storyNodeOrder: ['A'],
      nodes: [{ id: 'Only', title: 'Only', storyNodeIds: ['A'] }],
      edges: [],
    }, 2)).toBeUndefined();
  });
});
