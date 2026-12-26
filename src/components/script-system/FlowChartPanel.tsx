'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  type FlowGraph,
  type FlowGraphNode,
} from '@/lib/script-system/buildScriptFlowGraph';
import { placeEdgeLabels } from '@/lib/script-system/flowChartEdgeLabels';
import { displayChoiceLabel } from '@/lib/story-plot/headings';
import { PanelHeader } from '@/components/shared/PanelHeader';
import styles from './ScriptSplitView.module.css';

export type FlowChartPanelProps = {
  renderWiring?: (positions: Map<string, { x: number; y: number; layer: number }>) => React.ReactNode;
  tools?: React.ReactNode;
  layoutKey?: string;
  graph: FlowGraph;
  selectedPlotNodeId: string;
  previewNodeIds?: string[];
  title?: string;
  referenceLabel?: string;
  readOnly?: boolean;
  markedNodes?: string[];
  onToggleMarked?: (id: string) => void;
  onNodeMenu?: (id: string, x: number, y: number) => void;
  onSelectPlotNode: (plotNodeId: string) => void;
  onClose?: () => void;
};

export const FLOW_NODE_WIDTH = 180;
export const FLOW_NODE_HEIGHT = 48;
const NODE_WIDTH = FLOW_NODE_WIDTH;
const NODE_HEIGHT = FLOW_NODE_HEIGHT;
const H_GAP = 40;
const V_GAP = 72;
const PAD = 24;
const OUTER_ROUTE_GUTTER = 64;
const PARALLEL_ROUTE_GAP = 96;
const SELF_LOOP_RADIUS = 48;
const FLOW_BODY_HORIZONTAL_PADDING = 24;

export const MIN_FLOW_SCALE = 0.1;
export const MAX_FLOW_SCALE = 2;

export function calculateFitScale(containerWidth: number, canvasWidth: number): number {
  if (containerWidth <= 0 || canvasWidth <= 0) return 1;
  return Math.min(1, clampFlowScale(containerWidth / canvasWidth));
}

export function clampFlowScale(scale: number): number {
  return Math.min(MAX_FLOW_SCALE, Math.max(MIN_FLOW_SCALE, scale));
}

function compactLabel(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
}

function layoutLayers(nodes: FlowGraphNode[], edges: { from: string; to: string }[]) {
  if (nodes.length === 0) {
    return {
      positions: new Map<string, { x: number; y: number; layer: number }>(),
      width: PAD * 2,
      height: PAD * 2,
    };
  }

  const knownIds = new Set(nodes.map((node) => node.id));
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    if (!knownIds.has(edge.from) || !knownIds.has(edge.to)) continue;
    const list = adjacency.get(edge.from) ?? [];
    if (!list.includes(edge.to)) list.push(edge.to);
    adjacency.set(edge.from, list);
  }

  const firstId = nodes[0]?.id;
  const layerById = new Map<string, number>();
  const reachable = new Set<string>();
  const active = new Set<string>();
  const forwardAdjacency = new Map<string, string[]>();
  const pending = firstId ? [{ id: firstId, nextIndex: 0 }] : [];
  while (pending.length > 0) {
    const frame = pending[pending.length - 1];
    reachable.add(frame.id);
    active.add(frame.id);
    const target = adjacency.get(frame.id)?.[frame.nextIndex];
    if (target === undefined) {
      active.delete(frame.id);
      pending.pop();
      continue;
    }
    frame.nextIndex += 1;
    if (active.has(target)) continue;
    const targets = forwardAdjacency.get(frame.id) ?? [];
    targets.push(target);
    forwardAdjacency.set(frame.id, targets);
    if (!reachable.has(target)) pending.push({ id: target, nextIndex: 0 });
  }

  const indegree = new Map<string, number>();
  reachable.forEach((id) => indegree.set(id, 0));
  for (const [from, targets] of forwardAdjacency) {
    if (!reachable.has(from)) continue;
    for (const target of targets) {
      if (reachable.has(target)) {
        indegree.set(target, (indegree.get(target) ?? 0) + 1);
      }
    }
  }

  const queue = nodes
    .filter((node) => reachable.has(node.id) && (indegree.get(node.id) ?? 0) === 0)
    .map((node) => node.id);
  if (firstId) layerById.set(firstId, 0);
  while (queue.length > 0) {
    const id = queue.shift()!;
    const layer = layerById.get(id) ?? 0;
    for (const next of forwardAdjacency.get(id) ?? []) {
      if (!reachable.has(next)) continue;
      layerById.set(next, Math.max(layerById.get(next) ?? 0, layer + 1));
      const remaining = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }

  let orphanLayer =
    Math.max(0, ...Array.from(layerById.values()), -1) + 1;
  for (const node of nodes) {
    if (!layerById.has(node.id)) {
      layerById.set(node.id, orphanLayer);
      orphanLayer += 1;
    }
  }

  const byLayer = new Map<number, FlowGraphNode[]>();
  for (const node of nodes) {
    const layer = layerById.get(node.id) ?? 0;
    const list = byLayer.get(layer) ?? [];
    list.push(node);
    byLayer.set(layer, list);
  }

  const positions = new Map<string, { x: number; y: number; layer: number }>();
  let maxWidth = 0;
  const needsOuterRoute = edges.some((edge) => {
    const distance = (layerById.get(edge.to) ?? 0) - (layerById.get(edge.from) ?? 0);
    return distance <= 0 || distance > 1;
  });
  const parallelCounts = new Map<string, number>();
  let maxLoopCount = 0;
  for (const edge of edges) {
    const key = JSON.stringify([edge.from, edge.to]);
    const count = (parallelCounts.get(key) ?? 0) + 1;
    parallelCounts.set(key, count);
    if (edge.from === edge.to) maxLoopCount = Math.max(maxLoopCount, count);
  }
  const parallelGutter = (Math.max(1, ...parallelCounts.values()) - 1) * PARALLEL_ROUTE_GAP / 2;
  const loopClearance = maxLoopCount > 0
    ? (SELF_LOOP_RADIUS + (maxLoopCount - 1) * PARALLEL_ROUTE_GAP / 4) * .75 + OUTER_ROUTE_GUTTER
    : 0;
  const horizontalGap = H_GAP + loopClearance * 2;
  const horizontalPad = PAD + Math.max(needsOuterRoute ? OUTER_ROUTE_GUTTER : 0, parallelGutter, loopClearance);

  const layers = Array.from(byLayer.keys()).sort((a, b) => a - b);
  for (const layer of layers) {
    const layerNodes = byLayer.get(layer) ?? [];
    const rowWidth =
      layerNodes.length * NODE_WIDTH +
      Math.max(0, layerNodes.length - 1) * horizontalGap;
    maxWidth = Math.max(maxWidth, rowWidth);
    const startX = horizontalPad + Math.max(0, (maxWidth - rowWidth) / 2);
    layerNodes.forEach((node, index) => {
      positions.set(node.id, {
        x: startX + index * (NODE_WIDTH + horizontalGap),
        y: PAD + layer * (NODE_HEIGHT + V_GAP),
        layer,
      });
    });
  }

  // Re-center each layer against final maxWidth
  for (const layer of layers) {
    const layerNodes = byLayer.get(layer) ?? [];
    const rowWidth =
      layerNodes.length * NODE_WIDTH +
      Math.max(0, layerNodes.length - 1) * horizontalGap;
    const startX = horizontalPad + Math.max(0, (maxWidth - rowWidth) / 2);
    layerNodes.forEach((node, index) => {
      const prev = positions.get(node.id);
      if (!prev) return;
      positions.set(node.id, {
        ...prev,
        x: startX + index * (NODE_WIDTH + horizontalGap),
      });
    });
  }

  const maxLayer = layers.length > 0 ? Math.max(...layers) : 0;
  return {
    positions,
    width: maxWidth + horizontalPad * 2,
    height: PAD * 2 + (maxLayer + 1) * NODE_HEIGHT + maxLayer * V_GAP,
  };
}

function edgePath(
  from: { x: number; y: number; layer: number },
  to: { x: number; y: number; layer: number },
  canvasWidth: number,
  parallelOffset = 0,
): { path: string; route: 'direct' | 'outer' | 'loop' | 'feedback' | 'parallel'; labelX?: number; labelY?: number } {
  if (from.x === to.x && from.y === to.y) {
    const side = parallelOffset < 0 ? -1 : 1;
    const portX = from.x + (side > 0 ? NODE_WIDTH : 0);
    const radius = SELF_LOOP_RADIUS + Math.abs(parallelOffset) / 2;
    return {
      path: `M ${portX} ${from.y + NODE_HEIGHT * .75} C ${portX + side * radius} ${from.y + NODE_HEIGHT * .75}, ${portX + side * radius} ${from.y + NODE_HEIGHT * .25}, ${portX} ${from.y + NODE_HEIGHT * .25}`,
      route: 'loop',
      labelX: portX + side * radius * .75,
      labelY: from.y + NODE_HEIGHT / 2,
    };
  }
  const x1 = from.x + NODE_WIDTH / 2;
  const y1 = from.y + NODE_HEIGHT;
  const x2 = to.x + NODE_WIDTH / 2;
  const y2 = to.y;
  const parallelChannelX = parallelOffset < 0
    ? PAD + Math.abs(parallelOffset) / 2
    : canvasWidth - PAD - Math.abs(parallelOffset) / 2;
  if (to.layer <= from.layer) {
    const channelX = parallelChannelX;
    const bend = V_GAP / 3;
    return {
      path: `M ${x1} ${y1} C ${x1} ${y1 + bend}, ${channelX} ${y1 + bend}, ${channelX} ${y1 + bend} L ${channelX} ${y2 - bend} C ${channelX} ${y2 - bend / 2}, ${x2} ${y2 - bend / 2}, ${x2} ${y2}`,
      route: 'feedback',
      labelX: channelX,
      labelY: (y1 + y2) / 2,
    };
  }
  if (to.layer - from.layer > 1) {
    const channelX = parallelOffset !== 0 ? parallelChannelX : x1 <= x2 ? PAD : canvasWidth - PAD;
    const bend = Math.max(28, V_GAP * 0.65);
    const approachY = y2 - bend;
    return {
      path: `M ${x1} ${y1} C ${x1} ${y1 + bend}, ${channelX} ${y1 + bend}, ${channelX} ${approachY} C ${channelX} ${y2 - bend / 2}, ${x2} ${y2 - bend / 2}, ${x2} ${y2}`,
      route: 'outer',
      ...(parallelOffset !== 0 ? { labelX: channelX, labelY: (y1 + y2) / 2 } : {}),
    };
  }
  const midY = (y1 + y2) / 2;
  if (parallelOffset !== 0) {
    return {
      path: `M ${x1} ${y1} C ${x1 + parallelOffset * 4 / 3} ${midY}, ${x2 + parallelOffset * 4 / 3} ${midY}, ${x2} ${y2}`,
      route: 'parallel',
      labelX: (x1 + x2) / 2 + parallelOffset,
      labelY: midY,
    };
  }
  return {
    path: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
    route: 'direct',
  };
}

function mergeBranchRoute(
  from: { x: number; y: number; layer: number },
  target: { layer: number },
  junction: { x: number; y: number },
  canvasWidth: number
): { path: string; route: 'direct' | 'outer' } {
  const x1 = from.x + NODE_WIDTH / 2;
  const y1 = from.y + NODE_HEIGHT;
  if (target.layer - from.layer > 1) {
    const channelX = x1 <= junction.x ? PAD : canvasWidth - PAD;
    const bend = Math.max(28, V_GAP * 0.65);
    const approachY = junction.y - bend;
    return {
      path: `M ${x1} ${y1} C ${x1} ${y1 + bend}, ${channelX} ${y1 + bend}, ${channelX} ${approachY} C ${channelX} ${junction.y - bend / 2}, ${junction.x} ${junction.y - bend / 2}, ${junction.x} ${junction.y}`,
      route: 'outer',
    };
  }
  const midY = (y1 + junction.y) / 2;
  return {
    path: `M ${x1} ${y1} C ${x1} ${midY}, ${junction.x} ${midY}, ${junction.x} ${junction.y}`,
    route: 'direct',
  };
}

export function FlowChartPanel({
  graph,
  selectedPlotNodeId,
  renderWiring, tools, layoutKey,
  previewNodeIds = [],
  title = 'Flow chart',
  referenceLabel,
  readOnly = false,
  markedNodes, onToggleMarked, onNodeMenu, onSelectPlotNode,
  onClose,
}: FlowChartPanelProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const previewNodes = useMemo(() => new Set(previewNodeIds), [previewNodeIds]);
  const initialLayout = useMemo(
    () => layoutLayers(graph.nodes, graph.edges),
    [graph]
  );
  const storageKey = layoutKey && 'script-flow-layout:' + layoutKey;
  type Point = { x: number; y: number };
  const [manual, setManual] = useState<Record<string, Point>>(() => {
    try {
      const stored = storageKey && JSON.parse(localStorage.getItem(storageKey) || '{}');
      return stored && typeof stored === 'object' ? stored : {};
    } catch { return {}; }
  });
  const drag = useRef<{ id: string; pointer: number; start: Point; origin: Point; last: Point; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const layout = useMemo(() => {
    const positions = new Map(initialLayout.positions);
    let { width, height } = initialLayout;
    for (const [id, pos] of positions) {
      const point = manual[id];
      if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) continue;
      positions.set(id, { ...pos, x: point.x, y: point.y });
      width = Math.max(width, point.x + NODE_WIDTH + PAD);
      height = Math.max(height, point.y + NODE_HEIGHT + PAD);
    }
    return { positions, width, height };
  }, [initialLayout, manual]);
  const ordinaryMergeEdges = useMemo(() => {
    const incoming = new Map<string, FlowGraph['edges']>();
    for (const edge of graph.edges) {
      if (edge.optionText) continue;
      const from = layout.positions.get(edge.from);
      const to = layout.positions.get(edge.to);
      if (!from || !to || to.layer <= from.layer) continue;
      const edges = incoming.get(edge.to) ?? [];
      edges.push(edge);
      incoming.set(edge.to, edges);
    }
    return new Map([...incoming].filter(([, edges]) => edges.length > 1));
  }, [graph.edges, layout.positions]);

  const routedEdges = useMemo(() => {
    const groups = new Map<string, number[]>();
    graph.edges.forEach((edge, index) => {
      const key = JSON.stringify([edge.from, edge.to]);
      const indexes = groups.get(key) ?? [];
      indexes.push(index);
      groups.set(key, indexes);
    });
    const offsets = new Map<number, number>();
    for (const indexes of groups.values()) {
      indexes.forEach((edgeIndex, index) => {
        offsets.set(edgeIndex, (index - (indexes.length - 1) / 2) * PARALLEL_ROUTE_GAP);
      });
    }
    return graph.edges.map((edge, index) => {
      const from = layout.positions.get(edge.from);
      const to = layout.positions.get(edge.to);
      return from && to ? edgePath(from, to, layout.width, offsets.get(index)) : undefined;
    });
  }, [graph.edges, layout.positions, layout.width]);

  const edgeLabels = useMemo(() => {
    const anchors = graph.edges.flatMap((edge, index) => {
      if (!edge.optionText) return [];
      const from = layout.positions.get(edge.from);
      const to = layout.positions.get(edge.to);
      if (!from || !to) return [];
      const routed = routedEdges[index];
      return [{
        id: `${edge.from}-${edge.to}-${index}`,
        text: displayChoiceLabel(edge.optionText),
        x: routed?.labelX ?? (from.x + to.x) / 2 + NODE_WIDTH / 2,
        y: (routed?.labelY ?? (from.y + NODE_HEIGHT + to.y) / 2) - 5,
      }];
    });
    const placed = placeEdgeLabels(anchors);
    return new Map(placed.map((label) => [label.id, label]));
  }, [graph.edges, layout.positions, routedEdges]);

  const fitToWidth = useCallback(() => {
    const el = bodyRef.current;
    if (!el) return;
    const availableWidth = Math.max(0, el.clientWidth - FLOW_BODY_HORIZONTAL_PADDING);
    setScale(calculateFitScale(availableWidth, initialLayout.width));

  }, [initialLayout.width]);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    fitToWidth();
    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(fitToWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [fitToWidth]);

  const handleWheel = useCallback((event: ReactWheelEvent<HTMLDivElement>) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const factor = event.deltaY > 0 ? 0.9 : 1.1;
    setScale((current) => clampFlowScale(current * factor));
  }, []);

  return (
    <aside className={styles.flowPanel} aria-label={title}>
      <PanelHeader
        title={
          <span className={styles.flowTitleGroup}>
            <span>{title}</span>
            {referenceLabel ? (
              <span className={styles.flowPreviewBadge}>Reference: {referenceLabel}</span>
            ) : null}
            {previewNodes.size > 0 ? (
              <span className={styles.flowPreviewBadge}>Preview</span>
            ) : null}
          </span>
        }
        onClose={onClose}
        closeLabel="Close flow chart"
        hideClose={!onClose}
      />
      {tools}
      <div
        ref={bodyRef}
        className={styles.flowBody}
        onWheel={handleWheel}
      >
        {graph.nodes.length === 0 ? (
          <p className={styles.emptyState}>
            No flow nodes yet. Add Label values to script rows to build the chart.
          </p>
        ) : (
          <div
            className={styles.flowCanvasViewport}
            data-flow-scale-viewport="true"
            data-flow-scale={scale}
            style={{
              width: layout.width * scale,
              height: layout.height * scale,
            }}
          >
            <div
              className={styles.flowCanvas}
              style={{
                width: layout.width,
                height: layout.height,
                transform: `scale(${scale})`,
              }}
            >
              <svg
                className={styles.flowSvg}
                width={layout.width}
                height={layout.height}
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                role="img"
                aria-label="Script flow chart"
              >
              {!renderWiring && graph.edges.map((edge, index) => {
                if (!edge.optionText && ordinaryMergeEdges.get(edge.to)?.includes(edge)) return null;
                const routed = routedEdges[index];
                if (!routed) return null;
                const previewEdge = previewNodes.has(edge.from) || previewNodes.has(edge.to);
                const labelId = `${edge.from}-${edge.to}-${index}`;
                const label = edge.optionText ? edgeLabels.get(labelId) : undefined;
                return (
                  <g key={labelId}>
                    <path
                      d={routed.path}
                      data-flow-route={routed.route}
                      data-flow-preview-edge={previewEdge || undefined}
                      className={previewEdge ? styles.flowEdgePreview : styles.flowEdge}
                      fill="none"
                    />
                    {label ? (
                      <text
                        x={label.x}
                        y={label.y - (label.lines.length - 1) * 7}
                        textAnchor="middle"
                        className={styles.flowEdgeLabel}
                        data-flow-edge-label={labelId}
                      >
                        {label.lines.map((line, lineIndex) => (
                          <tspan
                            key={`${labelId}-${lineIndex}`}
                            x={label.x}
                            dy={lineIndex === 0 ? 0 : 14}
                          >
                            {line}
                          </tspan>
                        ))}
                        <title>{label.text}</title>
                      </text>
                    ) : null}
                  </g>
                );
              })}
              {!renderWiring && [...ordinaryMergeEdges].map(([targetId, edges]) => {
                const target = layout.positions.get(targetId);
                if (!target) return null;
                const junction = {
                  x: target.x + NODE_WIDTH / 2,
                  y: target.y - V_GAP / 2,
                };
                return (
                  <g key={`merge-${targetId}`} data-flow-merge-target={targetId}>
                    {edges.map((edge, index) => {
                      const from = layout.positions.get(edge.from);
                      if (!from) return null;
                      const routed = mergeBranchRoute(
                        from,
                        target,
                        junction,
                        layout.width
                      );
                      const previewEdge = previewNodes.has(edge.from) || previewNodes.has(targetId);
                      return (
                        <path
                          key={`${edge.from}-${index}`}
                          data-flow-merge-branch-from={edge.from}
                          data-flow-route={routed.route}
                          data-flow-preview-edge={previewEdge || undefined}
                          d={routed.path}
                          className={previewEdge ? styles.flowEdgePreview : styles.flowEdge}
                          fill="none"
                        />
                      );
                    })}
                    <circle
                      cx={junction.x}
                      cy={junction.y}
                      r={2}
                      className={styles.flowMergeJunction}
                    />
                    <path
                      d={`M ${junction.x} ${junction.y} L ${junction.x} ${target.y}`}
                      data-flow-preview-edge={previewNodes.has(targetId) || undefined}
                      className={previewNodes.has(targetId) ? styles.flowEdgePreview : styles.flowEdge}
                      fill="none"
                      data-flow-merge-trunk={targetId}
                    />
                  </g>
                );
              })}
              {graph.nodes.map((node) => {
                const pos = layout.positions.get(node.id);
                if (!pos) return null;
                const selected = selectedPlotNodeId === node.id;
                const preview = previewNodes.has(node.id);
                return (
                  <g
                    key={node.id}
                    data-flow-node-id={node.id}
                    data-copy-selected={markedNodes?.includes(node.id) || undefined}
                    data-flow-layer={pos.layer}
                    data-flow-preview-node={preview || undefined}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    className={styles.flowNode}
                    style={layoutKey && !readOnly && !preview ? { cursor: 'grab', touchAction: 'none', userSelect: 'none' } : undefined}
                    onPointerDown={e => {
                      suppressClick.current = false;
                      if (!layoutKey || readOnly || preview || e.button !== 0 || !e.isPrimary || e.ctrlKey || e.metaKey || e.shiftKey) return;
                      drag.current = { id: node.id, pointer: e.pointerId, start: { x: e.clientX, y: e.clientY }, origin: pos, last: pos, moved: false };
                      e.currentTarget.setPointerCapture(e.pointerId);
                    }}
                    onPointerMove={e => {
                      const d = drag.current;
                      if (!d || d.pointer !== e.pointerId || d.id !== node.id) return;
                      const dx = e.clientX - d.start.x, dy = e.clientY - d.start.y;
                      if (!d.moved && Math.hypot(dx, dy) < 4) return;
                      d.moved = true;
                      const point = { x: Math.max(0, d.origin.x + dx / scale), y: Math.max(0, d.origin.y + dy / scale) };
                      d.last = point;
                      setManual(previous => ({ ...previous, [node.id]: point }));
                    }}
                    onLostPointerCapture={e => {
                      const d = drag.current;
                      if (!d || d.pointer !== e.pointerId) return;
                      drag.current = null;
                      if (!d.moved) return;
                      suppressClick.current = true;
                      try { if (storageKey) localStorage.setItem(storageKey, JSON.stringify({ ...manual, [node.id]: d.last })); } catch { /* Keep the layout for this session. */ }
                    }}
                    onContextMenu={!onNodeMenu || preview || readOnly ? undefined : e => { e.preventDefault(); onNodeMenu(node.id, e.clientX, e.clientY); }}
                    onClick={preview || readOnly ? undefined : e => { if (suppressClick.current) return; e.currentTarget.focus(); if ((e.shiftKey || e.ctrlKey || e.metaKey) && onToggleMarked) onToggleMarked(node.id); else onSelectPlotNode(node.id); }}
                    role={preview || readOnly ? undefined : 'button'}
                    tabIndex={preview || readOnly ? undefined : 0}
                    onKeyDown={(event) => {
                      if (preview || readOnly) return;
                      if (onNodeMenu && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
                        event.preventDefault();
                        const bounds = event.currentTarget.getBoundingClientRect();
                        onNodeMenu(node.id, bounds.left, bounds.bottom);
                        return;
                      }
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onSelectPlotNode(node.id);
                      }
                    }}
                  >
                    <rect
                      width={NODE_WIDTH}
                      height={NODE_HEIGHT}
                      rx={8}
                      ry={8}
                      className={
                        preview
                          ? styles.flowNodePreview
                          : selected ? styles.flowNodeSelected : styles.flowNodeRect
                      }
                    />
                    <text
                      x={NODE_WIDTH / 2}
                      y={29}
                      textAnchor="middle"
                      className={styles.flowNodeLabel}
                    >
                      {compactLabel(node.label, 14)}
                    </text>
                    <title>{node.label}</title>
                  </g>
                );
              })}
              {renderWiring?.(layout.positions)}
              </svg>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
