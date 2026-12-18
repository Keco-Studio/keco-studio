/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import {
  getProductNavigationDestination,
  getProductNavigationState,
} from '@/lib/create-map/productNavigation';

let pathname = '/projects';
const push = jest.fn();

jest.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push }),
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => React.createElement('img', props),
}));

import { LeftNav } from '@/components/layout/LeftNav';

describe('Level Design product navigation', () => {
  beforeEach(() => {
    pathname = '/projects';
    push.mockClear();
    window.localStorage.clear();
  });

  it('recognizes Level Design without treating Map as active', () => {
    const state = getProductNavigationState('/level-design');

    expect(state.levelDesign).toBe(true);
    expect(state.createMap).toBe(false);
    expect(state.studio).toBe(false);
  });

  it('routes Level Design and Map independently', () => {
    expect(getProductNavigationDestination('/projects', 'levelDesign')).toBe('/level-design');
    expect(getProductNavigationDestination('/level-design', 'levelDesign')).toBeNull();
    expect(getProductNavigationDestination('/level-design', 'createMap')).toBe('/create-map');
  });

  it('renders Level Design as a distinct Design tool before Map', () => {
    render(<LeftNav />);
    fireEvent.click(screen.getByRole('button', { name: 'Design' }));

    const labels = within(screen.getByRole('group', { name: 'Design tools' }))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));

    expect(labels).toEqual([
      'Simulator',
      'Script',
      'Level Design',
      'Storyboard',
      'Map',
      'System',
      'System Designer',
    ]);
  });
});
