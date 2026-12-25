/** @jest-environment jsdom */

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { SidebarProjectQuickNav } from '@/components/layout/components/SidebarProjectQuickNav';

jest.mock('next/navigation', () => ({ usePathname: () => '/project-1/recent', useRouter: () => ({ push: jest.fn() }) }));
jest.mock('next/image', () => ({ __esModule: true, default: () => null }));
afterEach(cleanup);

it('keeps Recent but removes Settings from project shortcuts', () => {
  render(<SidebarProjectQuickNav projectId="project-1" />);
  expect(screen.getByRole('button', { name: 'Recent' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
});
