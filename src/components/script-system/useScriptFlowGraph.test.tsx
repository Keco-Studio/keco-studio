/** @jest-environment jsdom */

import { cleanup, renderHook } from '@testing-library/react';
import type { FlowGraph } from '@/lib/script-system/buildScriptFlowGraph';
import { useScriptFlowGraph } from './useScriptFlowGraph';

const graph: FlowGraph = {
  nodes: [
    { id: 'Start', label: 'Shelter', rowIndex: 0, rowIndexes: [0] },
    { id: 'Talk', label: 'Umbrella', rowIndex: 1, rowIndexes: [1] },
    { id: 'Watch', label: 'Silence', rowIndex: 2, rowIndexes: [2] },
    { id: 'Merge', label: 'Bus', rowIndex: 3, rowIndexes: [3] },
  ],
  edges: [
    { from: 'Start', to: 'Talk', optionIndex: 0, optionText: 'Speak' },
    { from: 'Start', to: 'Watch', optionIndex: 1, optionText: 'Wait' },
    { from: 'Talk', to: 'Merge' },
    { from: 'Watch', to: 'Merge' },
  ],
};
const initial = {
  libraryId: 'lib',
  rows: ['start', 'talk', 'watch', 'merge'].map(id => ({ id })),
  flowRows: ['Rain', 'Hello', 'Silence', 'Bus'].map(Content => ({ Content })),
  persistedGraph: graph as FlowGraph | undefined,
};

afterEach(cleanup);

it('retains branch identity across consecutive insert, delete and reorder refreshes', () => {
  const { result, rerender } = renderHook(useScriptFlowGraph, { initialProps: initial });
  rerender({
    ...initial,
    persistedGraph: undefined,
    rows: ['start', 'talk', 'inserted', 'watch', 'merge'].map(id => ({ id })),
    flowRows: ['Rain', 'Hello', 'New line', 'Silence', 'Bus'].map(Content => ({ Content })),
  });
  expect(result.current.nodes.map(node => [node.id, node.rowIndexes])).toEqual([
    ['Start', [0]], ['Talk', [1, 2]], ['Watch', [3]], ['Merge', [4]],
  ]);
  expect(result.current.edges).toEqual(graph.edges);

  rerender({
    ...initial,
    persistedGraph: undefined,
    rows: ['start', 'watch', 'talk', 'merge'].map(id => ({ id })),
    flowRows: ['Rain', 'Silence', 'Hello', 'Bus'].map(Content => ({ Content })),
  });
  expect(result.current.nodes.map(node => [node.id, node.rowIndexes])).toEqual([
    ['Start', [0]], ['Talk', [2]], ['Watch', [1]], ['Merge', [3]],
  ]);
  expect(result.current.edges).toEqual(graph.edges);
});

it('removes only the deleted branch rather than rebuilding the remaining branches as a chain', () => {
  const { result, rerender } = renderHook(useScriptFlowGraph, { initialProps: initial });
  rerender({
    ...initial,
    persistedGraph: undefined,
    rows: ['start', 'watch', 'merge'].map(id => ({ id })),
    flowRows: ['Rain', 'Silence', 'Bus'].map(Content => ({ Content })),
  });
  expect(result.current.nodes.map(node => node.id)).toEqual(['Start', 'Watch', 'Merge']);
  expect(result.current.edges).toEqual([
    { from: 'Start', to: 'Watch', optionIndex: 1, optionText: 'Wait' },
    { from: 'Watch', to: 'Merge' },
  ]);
});

it('accepts updated saved connections with unchanged row IDs', () => {
  const { result, rerender } = renderHook(useScriptFlowGraph, { initialProps: initial });
  rerender({ ...initial, persistedGraph: { ...graph, edges: [graph.edges[0]] } });
  expect(result.current.edges).toEqual([
    { from: 'Start', to: 'Talk', optionIndex: 0, optionText: 'Speak' },
  ]);
});

it('does not carry the previous library graph into an empty library', () => {
  const { result, rerender } = renderHook(useScriptFlowGraph, { initialProps: initial });
  rerender({ libraryId: 'other', rows: [], flowRows: [], persistedGraph: undefined });
  expect(result.current).toEqual({ nodes: [], edges: [] });
});

it('rebuilds choices for scripts that have never had a saved plot plan', () => {
  const { result, rerender } = renderHook(useScriptFlowGraph, {
    initialProps: { ...initial, persistedGraph: undefined },
  });
  rerender({
    ...initial,
    persistedGraph: undefined,
    flowRows: [
      { Label: 'Start', Content: 'Rain', Option0: 'Speak', Option0_Next: 'Jump Talk' },
      { Label: 'Talk', Content: 'Hello' },
      { Label: 'Watch', Content: 'Silence' },
      { Label: 'Merge', Content: 'Bus' },
    ],
  });
  expect(result.current.edges).toContainEqual({
    from: 'Start', to: 'Talk', optionIndex: 0, optionText: 'Speak',
  });
});
