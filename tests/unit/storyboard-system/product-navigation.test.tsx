/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';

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
import {
  getProductNavigationDestination,
  getProductNavigationState,
} from '@/lib/create-map/productNavigation';

describe('Storyboard product navigation', () => {
  beforeEach(() => {
    pathname = '/projects';
    push.mockReset();
    window.localStorage.clear();
  });

  it('recognizes Storyboard routes and keeps the active project when switching products', () => {
    expect(getProductNavigationState('/storyboard-system/11111111-1111-4111-8111-111111111111/board')).toMatchObject({
      studio: false,
      storyboard: true,
    });
    expect(getProductNavigationDestination('/projects', 'storyboard', {
      activeProjectId: '11111111-1111-4111-8111-111111111111',
    })).toBe('/storyboard-system/11111111-1111-4111-8111-111111111111');
  });

  it('renders Storyboard as its own Design tool beside Script', () => {
    render(<LeftNav />);
    fireEvent.click(screen.getByRole('button', { name: 'Design' }));

    const tools = within(screen.getByRole('group', { name: 'Design tools' }))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));
    expect(tools).toEqual([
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
