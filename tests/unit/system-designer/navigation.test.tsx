/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { LeftNav } from '@/components/layout/LeftNav';
import {
  getProductNavigationDestination,
  getProductNavigationState,
} from '@/lib/create-map/productNavigation';
import { isSystemDesignerPath } from '@/lib/system-designer/isSystemDesignerPath';
import { parseRouteParams, SPECIAL_ROUTE_SEGMENTS } from '@/lib/utils/routeParams';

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

describe('System Designer product navigation', () => {
  beforeEach(() => {
    pathname = '/projects';
    push.mockClear();
    window.localStorage.clear();
  });

  it('recognizes only the dedicated route and excludes it from project parsing', () => {
    expect(isSystemDesignerPath('/system-designer')).toBe(true);
    expect(isSystemDesignerPath('/system-designer/template')).toBe(true);
    expect(isSystemDesignerPath('/game-design-systems')).toBe(false);
    expect(isSystemDesignerPath('/system-designer-old')).toBe(false);
    expect(SPECIAL_ROUTE_SEGMENTS).toContain('system-designer');
    expect(parseRouteParams('/system-designer').projectId).toBeNull();
  });

  it('activates independently from the existing Game Design System product', () => {
    const designer = getProductNavigationState('/system-designer');
    const gds = getProductNavigationState('/gdd');

    expect(designer.systemDesigner).toBe(true);
    expect(designer.gameDesignSystem).toBe(false);
    expect(designer.studio).toBe(false);
    expect(gds.systemDesigner).toBe(false);
    expect(gds.gameDesignSystem).toBe(true);
    expect(getProductNavigationDestination('/projects', 'gameDesignSystem')).toBe('/gdd');
    expect(getProductNavigationDestination('/projects', 'systemDesigner')).toBe('/system-designer');
    expect(getProductNavigationDestination('/system-designer', 'systemDesigner')).toBeNull();
  });

  it('keeps GDD and System Designer as separate adjacent controls', () => {
    render(<LeftNav />);
    fireEvent.click(screen.getByRole('button', { name: 'Design' }));

    const labels = within(screen.getByRole('group', { name: 'Design tools' }))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));
    expect(labels.slice(-2)).toEqual(['GDD', 'System Designer']);

    expect(screen.getByRole('button', { name: 'System Designer' }).textContent).toContain('System Designer');

    fireEvent.click(screen.getByRole('button', { name: 'System Designer' }));
    expect(push).toHaveBeenCalledWith('/system-designer');
  });

  it('marks only System Designer current on its route', () => {
    pathname = '/system-designer';
    render(<LeftNav />);

    expect(screen.getByRole('button', { name: 'System Designer' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'GDD' }).getAttribute('aria-current')).toBeNull();
  });
});
