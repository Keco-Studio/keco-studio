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
  getProductNavigationState,
} from '@/lib/create-map/productNavigation';

describe('legacy Storyboard navigation', () => {
  beforeEach(() => {
    pathname = '/projects';
    push.mockReset();
    window.localStorage.clear();
  });

  it('does not treat legacy Storyboard URLs as a standalone product workspace', () => {
    expect(getProductNavigationState('/storyboard-system/11111111-1111-4111-8111-111111111111/board')).toMatchObject({
      studio: true,
      storyboard: false,
    });
  });

  it('does not render Storyboard in the Design tools', () => {
    render(<LeftNav />);
    fireEvent.click(screen.getByRole('button', { name: 'Design' }));

    const tools = within(screen.getByRole('group', { name: 'Design tools' }))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));
    expect(tools).toEqual([
      'Simulator',
      'Script',
      'Level Design',
      'Map',
      'GDD',
      'System Designer',
    ]);
  });
});
