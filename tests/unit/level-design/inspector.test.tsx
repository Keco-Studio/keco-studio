/** @jest-environment jsdom */

import React from 'react';
import { render, screen } from '@testing-library/react';
import { LevelDesignInspector } from '@/features/level-design/components/LevelDesignInspector';
import { createEmptyLevelDesignScene, type LevelElement } from '@/features/level-design/model/scene';

const elements: LevelElement[] = [
  {
    id: '91db99be-a667-4e54-8bc6-fc7700b41eb8', kind: 'terrain', layer: 'terrain',
    x: 64, y: 64, zIndex: 0, width: 96, height: 64, traversal: 'passable', notes: '',
  },
  {
    id: 'f8a2a8cf-8a9e-4a54-96d6-5fddfce2e872', kind: 'marker', layer: 'markers',
    x: 128, y: 128, zIndex: 1, markerType: 'spawn', name: 'Spawn', notes: '',
  },
  {
    id: '55b2c4c9-5639-49f2-a2be-0b0c7bdde373', kind: 'label', layer: 'markers',
    x: 192, y: 192, zIndex: 2, text: 'Note', fontSize: 18, color: '#20212b', anchor: null,
  },
];

describe('Level Design inspector', () => {
  it('keeps a page summary visible when no element is selected', () => {
    render(<LevelDesignInspector
      scene={{ ...createEmptyLevelDesignScene(), elements }}
      selectionIds={[]}
      readOnly={false}
      onCommand={jest.fn()}
    />);

    expect(screen.getByRole('complementary', { name: 'Properties' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Page' })).toBeTruthy();
    expect(screen.getByText('Terrain blocks')).toBeTruthy();
    expect(screen.getByText('Markers & notes')).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
  });
});
