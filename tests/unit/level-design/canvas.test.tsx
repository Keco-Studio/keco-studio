/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { LevelDesignCanvas } from '@/features/level-design/components/LevelDesignCanvas';
import { createEmptyLevelDesignScene, type TerrainBlock } from '@/features/level-design/model/scene';

const block: TerrainBlock = {
  id: '91db99be-a667-4e54-8bc6-fc7700b41eb8', kind: 'terrain', layer: 'terrain',
  x: 64, y: 64, zIndex: 0, width: 96, height: 64, traversal: 'passable', notes: '',
};

describe('Level Design SVG canvas', () => {
  beforeAll(() => {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent });
  });

  it('commits one snapped rectangle after a drag', () => {
    const onCommand = jest.fn();
    render(<LevelDesignCanvas
      scene={{ ...createEmptyLevelDesignScene(), viewport: { zoom: 1, panX: 0, panY: 0 } }}
      activeTool="rectangle"
      selectionIds={[]}
      readOnly={false}
      onCommand={onCommand}
      onSelectionChange={jest.fn()}
      onToolChange={jest.fn()}
    />);
    const canvas = screen.getByTestId('level-design-canvas');
    Object.defineProperty(canvas, 'getBoundingClientRect', { value: () => ({ left: 0, top: 0, width: 1600, height: 900 }) });

    fireEvent.pointerDown(canvas, { clientX: 64, clientY: 64, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 160, clientY: 128, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 160, clientY: 128, pointerId: 1 });

    expect(onCommand).toHaveBeenCalledWith(expect.objectContaining({
      type: 'add',
      element: expect.objectContaining({ kind: 'terrain', x: 64, y: 64, width: 96, height: 64 }),
    }));
  });

  it('renders traversal state and omits hidden layers', () => {
    const { rerender } = render(<LevelDesignCanvas
      scene={{ ...createEmptyLevelDesignScene(), elements: [block] }}
      activeTool="select"
      selectionIds={[]}
      readOnly={false}
      onCommand={jest.fn()}
      onSelectionChange={jest.fn()}
      onToolChange={jest.fn()}
    />);
    expect(screen.getByTestId(`level-element-${block.id}`).getAttribute('data-traversal')).toBe('passable');

    rerender(<LevelDesignCanvas
      scene={{
        ...createEmptyLevelDesignScene(),
        layers: { terrain: { visible: false, locked: false }, markers: { visible: true, locked: false } },
        elements: [block],
      }}
      activeTool="select"
      selectionIds={[]}
      readOnly={false}
      onCommand={jest.fn()}
      onSelectionChange={jest.fn()}
      onToolChange={jest.fn()}
    />);
    expect(screen.queryByTestId(`level-element-${block.id}`)).toBeNull();
  });

  it('places a named marker on the marker layer', () => {
    const onCommand = jest.fn();
    render(<LevelDesignCanvas
      scene={{ ...createEmptyLevelDesignScene(), viewport: { zoom: 1, panX: 0, panY: 0 } }}
      activeTool="marker:npc"
      selectionIds={[]}
      readOnly={false}
      onCommand={onCommand}
      onSelectionChange={jest.fn()}
      onToolChange={jest.fn()}
    />);
    const canvas = screen.getByTestId('level-design-canvas');
    Object.defineProperty(canvas, 'getBoundingClientRect', { value: () => ({ left: 0, top: 0, width: 1600, height: 900 }) });
    fireEvent.pointerDown(canvas, { clientX: 103, clientY: 99, pointerId: 1 });

    expect(onCommand).toHaveBeenCalledWith(expect.objectContaining({
      type: 'add', element: expect.objectContaining({ kind: 'marker', markerType: 'npc', x: 96, y: 96 }),
    }));
  });

  it('paints a freehand stroke as multiple grid cells', () => {
    const onCommand = jest.fn();
    render(<LevelDesignCanvas
      scene={{ ...createEmptyLevelDesignScene(), viewport: { zoom: 1, panX: 0, panY: 0 } }}
      activeTool="brush"
      selectionIds={[]}
      readOnly={false}
      onCommand={onCommand}
      onSelectionChange={jest.fn()}
      onToolChange={jest.fn()}
    />);
    const canvas = screen.getByTestId('level-design-canvas');
    Object.defineProperty(canvas, 'getBoundingClientRect', { value: () => ({ left: 0, top: 0, width: 1600, height: 900 }) });

    fireEvent.pointerDown(canvas, { clientX: 64, clientY: 64, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 160, clientY: 64, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 160, clientY: 64, pointerId: 1 });

    expect(onCommand).toHaveBeenCalledWith(expect.objectContaining({
      type: 'add-many',
      elements: expect.arrayContaining([
        expect.objectContaining({ kind: 'terrain', x: 64, y: 64, width: 32, height: 32 }),
        expect.objectContaining({ kind: 'terrain', x: 128, y: 64, width: 32, height: 32 }),
      ]),
    }));
  });

  it('drags a selected terrain block and emits one move command', () => {
    const onCommand = jest.fn();
    render(<LevelDesignCanvas
      scene={{ ...createEmptyLevelDesignScene(), viewport: { zoom: 1, panX: 0, panY: 0 }, elements: [block] }}
      activeTool="select"
      selectionIds={[]}
      readOnly={false}
      onCommand={onCommand}
      onSelectionChange={jest.fn()}
      onToolChange={jest.fn()}
    />);
    const canvas = screen.getByTestId('level-design-canvas');
    const element = screen.getByTestId(`level-element-${block.id}`);
    Object.defineProperty(canvas, 'getBoundingClientRect', { value: () => ({ left: 0, top: 0, width: 1600, height: 900 }) });

    fireEvent.pointerDown(element, { clientX: 80, clientY: 80, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 144, clientY: 112, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 144, clientY: 112, pointerId: 1 });

    expect(onCommand).toHaveBeenCalledWith({ type: 'move', ids: [block.id], dx: 64, dy: 32 });
  });

  it('shows the active tool cursor while the pointer is inside the canvas', () => {
    render(<LevelDesignCanvas
      scene={createEmptyLevelDesignScene()}
      activeTool="brush"
      selectionIds={[]}
      readOnly={false}
      onCommand={jest.fn()}
      onSelectionChange={jest.fn()}
      onToolChange={jest.fn()}
    />);
    const canvas = screen.getByTestId('level-design-canvas');

    fireEvent.pointerEnter(canvas, { clientX: 64, clientY: 64, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 96, clientY: 96, pointerId: 1 });

    expect(screen.getByTestId('level-design-tool-cursor').getAttribute('data-tool')).toBe('brush');
  });

  it('hides the active tool cursor after leaving the canvas', () => {
    render(<LevelDesignCanvas
      scene={createEmptyLevelDesignScene()}
      activeTool="eraser"
      selectionIds={[]}
      readOnly={false}
      onCommand={jest.fn()}
      onSelectionChange={jest.fn()}
      onToolChange={jest.fn()}
    />);
    const canvas = screen.getByTestId('level-design-canvas');

    fireEvent.pointerMove(canvas, { clientX: 64, clientY: 64, pointerId: 1 });
    expect(screen.getByTestId('level-design-tool-cursor')).toBeTruthy();

    fireEvent.pointerLeave(canvas, { pointerId: 1 });

    expect(screen.queryByTestId('level-design-tool-cursor')).toBeNull();
  });
});
