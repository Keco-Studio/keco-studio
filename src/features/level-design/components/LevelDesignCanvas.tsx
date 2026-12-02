'use client';

import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { LevelDesignCommand } from '../model/editorReducer';
import { snapToGrid, type LevelDesignSceneV1, type LevelElement, type LevelMarker } from '../model/scene';
import { screenToScenePoint, type Point } from '../model/viewport';
import styles from '../LevelDesignWorkspace.module.css';

export type LevelDesignTool = 'select' | 'brush' | 'rectangle' | 'eraser' | 'label' | `marker:${LevelMarker['markerType']}`;

type Props = {
  scene: LevelDesignSceneV1;
  activeTool: LevelDesignTool;
  selectionIds: string[];
  readOnly: boolean;
  onCommand: (command: LevelDesignCommand) => void;
  onSelectionChange: (ids: string[]) => void;
  onToolChange: (tool: LevelDesignTool) => void;
};

const colors = { neutral: '#aeb3bf', passable: '#58a878', blocked: '#d86060', conditional: '#d6a53b' };
const glyphs: Record<LevelMarker['markerType'], string> = { spawn: 'S', player: 'P', npc: 'N', door: 'D', portal: '↗' };
const makeId = () => globalThis.crypto?.randomUUID?.() ?? `level-${Date.now()}-${Math.random()}`;
type DragState = { start: Point; ids: string[] };

function cellKey(x: number, y: number) { return `${x}:${y}`; }

export function LevelDesignCanvas(props: Props) {
  const start = useRef<Point | null>(null);
  const drag = useRef<DragState | null>(null);
  const brushLast = useRef<Point | null>(null);
  const brushCells = useRef(new Map<string, Point>());
  const dragDeltaRef = useRef<Point>({ x: 0, y: 0 });
  const [preview, setPreview] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [dragDelta, setDragDelta] = useState<Point>({ x: 0, y: 0 });
  const [brushPreview, setBrushPreview] = useState<Point[]>([]);
  const point = (event: ReactPointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return screenToScenePoint(
      {
        x: (event.clientX - rect.left) * (props.scene.size.width / Math.max(rect.width, 1)),
        y: (event.clientY - rect.top) * (props.scene.size.height / Math.max(rect.height, 1)),
      },
      {
        zoom: props.scene.viewport.zoom ?? 1,
        panX: props.scene.viewport.panX ?? 0,
        panY: props.scene.viewport.panY ?? 0,
      },
    );
  };
  const snapped = (value: number) => snapToGrid(value, props.scene.grid.size);
  const addAt = (position: Point) => {
    if (props.activeTool.startsWith('marker:')) {
      const markerType = props.activeTool.slice(7) as LevelMarker['markerType'];
      props.onCommand({ type: 'add', element: { id: makeId(), kind: 'marker', layer: 'markers', markerType, name: markerType === 'npc' ? 'NPC' : markerType[0].toUpperCase() + markerType.slice(1), notes: '', x: snapped(position.x), y: snapped(position.y), zIndex: props.scene.elements.length } });
      return true;
    }
    if (props.activeTool === 'label') {
      props.onCommand({ type: 'add', element: { id: makeId(), kind: 'label', layer: 'markers', text: 'Note', fontSize: 18, color: '#20212b', anchor: null, x: snapped(position.x), y: snapped(position.y), zIndex: props.scene.elements.length } });
      return true;
    }
    return false;
  };
  const addBrushLine = (from: Point, to: Point) => {
    const grid = props.scene.grid.size;
    const distance = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    const steps = Math.max(1, Math.ceil(distance / grid));
    for (let index = 0; index <= steps; index += 1) {
      const ratio = index / steps;
      const x = Math.min(props.scene.size.width - grid, Math.max(0, snapToGrid(from.x + (to.x - from.x) * ratio, grid)));
      const y = Math.min(props.scene.size.height - grid, Math.max(0, snapToGrid(from.y + (to.y - from.y) * ratio, grid)));
      brushCells.current.set(cellKey(x, y), { x, y });
    }
    setBrushPreview([...brushCells.current.values()]);
  };
  const pointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (props.readOnly) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const position = point(event);
    if (props.activeTool === 'brush') {
      brushCells.current.clear();
      brushLast.current = position;
      addBrushLine(position, position);
      return;
    }
    const target = (event.target as Element).closest('[data-element-id]') as HTMLElement | null;
    if (target) {
      const id = target.dataset.elementId;
      if (!id) return;
      if (props.activeTool === 'eraser') props.onCommand({ type: 'delete', ids: [id] });
      else if (props.activeTool === 'select') {
        const ids = event.shiftKey ? [...new Set([...props.selectionIds, id])] : props.selectionIds.includes(id) ? props.selectionIds : [id];
        props.onSelectionChange(ids);
        drag.current = { start: position, ids };
        dragDeltaRef.current = { x: 0, y: 0 };
        setDragDelta({ x: 0, y: 0 });
      }
      return;
    }
    if (addAt(position)) return;
    if (props.activeTool === 'rectangle') {
      start.current = { x: snapped(position.x), y: snapped(position.y) };
      setPreview({ ...start.current, width: props.scene.grid.size, height: props.scene.grid.size });
    } else if (props.activeTool === 'select') props.onSelectionChange([]);
  };
  const pointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (drag.current) {
      const current = point(event);
      dragDeltaRef.current = { x: current.x - drag.current.start.x, y: current.y - drag.current.start.y };
      setDragDelta(dragDeltaRef.current);
      return;
    }
    if (brushLast.current) {
      const current = point(event);
      addBrushLine(brushLast.current, current);
      brushLast.current = current;
      return;
    }
    if (!start.current) return;
    const current = point(event);
    const x = snapped(Math.min(start.current.x, current.x));
    const y = snapped(Math.min(start.current.y, current.y));
    const width = Math.max(props.scene.grid.size, snapped(Math.abs(current.x - start.current.x)));
    const height = Math.max(props.scene.grid.size, snapped(Math.abs(current.y - start.current.y)));
    setPreview({ x, y, width, height });
  };
  const pointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (drag.current) {
      const current = drag.current;
      const dx = snapToGrid(dragDeltaRef.current.x, props.scene.grid.size);
      const dy = snapToGrid(dragDeltaRef.current.y, props.scene.grid.size);
      if (dx || dy) props.onCommand({ type: 'move', ids: current.ids, dx, dy });
      drag.current = null;
      dragDeltaRef.current = { x: 0, y: 0 };
      setDragDelta({ x: 0, y: 0 });
      return;
    }
    if (brushLast.current) {
      const elements = [...brushCells.current.values()].map((cell) => ({
        id: makeId(), kind: 'terrain' as const, layer: 'terrain' as const,
        x: cell.x, y: cell.y, width: props.scene.grid.size, height: props.scene.grid.size,
        zIndex: props.scene.elements.length, traversal: 'neutral' as const, notes: '',
      }));
      if (elements.length) props.onCommand({ type: 'add-many', elements });
      brushLast.current = null;
      brushCells.current.clear();
      setBrushPreview([]);
      return;
    }
    if (!start.current || !preview) return;
    props.onCommand({ type: 'add', element: { id: makeId(), kind: 'terrain', layer: 'terrain', x: preview.x, y: preview.y, width: preview.width, height: preview.height, zIndex: props.scene.elements.length, traversal: 'neutral', notes: '' } });
    start.current = null;
    setPreview(null);
    props.onToolChange('select');
  };
  const visible = (element: LevelElement) => props.scene.layers[element.layer].visible;
  return (
    <svg data-testid="level-design-canvas" className={styles.canvas} viewBox={`0 0 ${props.scene.size.width} ${props.scene.size.height}`} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onDoubleClick={() => props.onToolChange('select')}>
      <defs><pattern id="level-grid" width={props.scene.grid.size} height={props.scene.grid.size} patternUnits="userSpaceOnUse"><path d={`M ${props.scene.grid.size} 0 L 0 0 0 ${props.scene.grid.size}`} fill="none" stroke="#dfe2e8" strokeWidth="1" /></pattern></defs>
      <rect width="100%" height="100%" fill="#fbfcfd" />
      <g transform={`translate(${props.scene.viewport.panX ?? 0} ${props.scene.viewport.panY ?? 0}) scale(${props.scene.viewport.zoom ?? 1})`}>
        {props.scene.grid.visible ? <rect width={props.scene.size.width} height={props.scene.size.height} fill="url(#level-grid)" /> : null}
        {props.scene.elements.filter(visible).sort((a, b) => a.zIndex - b.zIndex).map((element) => {
          const selected = props.selectionIds.includes(element.id);
          const dx = selected ? dragDelta.x : 0;
          const dy = selected ? dragDelta.y : 0;
          if (element.kind === 'terrain') return <rect key={element.id} data-testid={`level-element-${element.id}`} data-element-id={element.id} data-element-kind="terrain" data-traversal={element.traversal} x={element.x + dx} y={element.y + dy} width={element.width} height={element.height} rx="3" fill={colors[element.traversal]} fillOpacity="0.52" stroke={selected ? '#5d4bc4' : colors[element.traversal]} strokeWidth={selected ? 4 : 2} />;
          if (element.kind === 'marker') return <g key={element.id} data-testid={`level-element-${element.id}`} data-element-id={element.id} data-element-kind="marker" transform={`translate(${element.x + dx} ${element.y + dy})`}><rect x="-18" y="-28" width="36" height="56" rx="18" fill="#fff" stroke={selected ? '#5d4bc4' : '#4c5260'} strokeWidth={selected ? 4 : 2} /><text textAnchor="middle" dominantBaseline="central" fontSize="16" fontWeight="700">{glyphs[element.markerType]}</text><text y="43" textAnchor="middle" fontSize="14">{element.name}</text></g>;
          return <g key={element.id} data-testid={`level-element-${element.id}`} data-element-id={element.id} data-element-kind="label"><line x1={(element.anchor?.x ?? element.x) + dx} y1={(element.anchor?.y ?? element.y) + dy} x2={element.x + dx} y2={element.y + dy} stroke={element.color} /><text x={element.x + dx} y={element.y + dy} fill={element.color} fontSize={element.fontSize} stroke={selected ? '#fff' : 'none'} strokeWidth="3" paintOrder="stroke">{element.text}</text></g>;
        })}
        {brushPreview.map((cell) => <rect key={cellKey(cell.x, cell.y)} className={styles.brushPreview} x={cell.x} y={cell.y} width={props.scene.grid.size} height={props.scene.grid.size} />)}
        {preview ? <rect className={styles.previewRect} x={preview.x} y={preview.y} width={preview.width} height={preview.height} /> : null}
      </g>
    </svg>
  );
}
