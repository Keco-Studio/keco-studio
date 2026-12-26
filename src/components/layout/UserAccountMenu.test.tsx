/** @jest-environment jsdom */

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UserAccountMenu } from './UserAccountMenu';

const push = jest.fn();
const signOut = jest.fn(async () => undefined);

jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const profile = {
  id: 'user-1', email: 'designer@example.com', username: 'Designer',
  full_name: null, avatar_url: null,
};

function renderMenu(overrides = {}) {
  return render(<UserAccountMenu
    userProfile={profile}
    projectId="project-1"
    projectName="Card game"
    canInvite
    isKecoAdmin={false}
    onSignOut={signOut}
    {...overrides}
  />);
}

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false, media: query, onchange: null,
      addListener: jest.fn(), removeListener: jest.fn(),
      addEventListener: jest.fn(), removeEventListener: jest.fn(), dispatchEvent: jest.fn(),
    }),
  });
});

afterEach(() => { cleanup(); jest.clearAllMocks(); });

it('shows real identity and current project, without demo workspaces', async () => {
  renderMenu();
  await userEvent.click(screen.getByRole('button', { name: 'User menu' }));
  expect(screen.getByText('designer@example.com')).toBeTruthy();
  expect(screen.getByText('Designer')).toBeTruthy();
  expect(screen.getByRole('menuitem', { name: /Card game/ })).toBeTruthy();
  expect(screen.queryByText('kao@keco.studio')).toBeNull();
  expect(screen.queryByText('Free')).toBeNull();
});

it.each([
  ['Settings', '/account'],
  ['Personal profile', '/account#profile'],
  ['View all plans', '/billing'],
  ['Invite members', '/project-1/admin/collaborators'],
  ['MCP', '/mcp'],
  [/Card game/, '/project-1/admin'],
])('routes %s to its real settings section and closes the menu', async (name, href) => {
  renderMenu();
  await userEvent.click(screen.getByRole('button', { name: 'User menu' }));
  await userEvent.click(screen.getByRole('menuitem', { name }));
  expect(push).toHaveBeenCalledWith(href);
  expect(screen.queryByRole('menu')).toBeNull();
});

it('hides project actions without a project and restricts invitation/admin entries', async () => {
  renderMenu({ projectId: null, projectName: null, canInvite: false });
  await userEvent.click(screen.getByRole('button', { name: 'User menu' }));
  expect(screen.queryByRole('menuitem', { name: /Current project|Invite members|Keco Admin/ })).toBeNull();
  expect(screen.getByRole('menuitem', { name: 'Settings' })).toBeTruthy();
});

it('keeps Keco Admin available to authorized administrators', async () => {
  renderMenu({ isKecoAdmin: true });
  await userEvent.click(screen.getByRole('button', { name: 'User menu' }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Keco Admin' }));
  expect(push).toHaveBeenCalledWith('/keco-admin');
});

it.each([false, true])('keeps the account navigation order with admin access %s', async (isKecoAdmin) => {
  renderMenu({ isKecoAdmin });
  await userEvent.click(screen.getByRole('button', { name: 'User menu' }));
  const items = screen.getAllByRole('menuitem').map((item) => item.textContent);
  const expected = isKecoAdmin ? ['MCP', 'Keco Admin', 'Logout'] : ['MCP', 'Logout'];
  expect(items.slice(-expected.length)).toEqual(expected);
});

it('supports keyboard navigation, Escape, and click-away dismissal', async () => {
  renderMenu();
  const trigger = screen.getByRole('button', { name: 'User menu' });
  trigger.focus();
  await userEvent.keyboard('{ArrowDown}');
  expect(screen.getByRole('menuitem', { name: /Card game/ })).toBe(document.activeElement);
  await userEvent.keyboard('{End}');
  expect(screen.getByRole('menuitem', { name: 'Logout' })).toBe(document.activeElement);
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  await userEvent.click(trigger);
  fireEvent.mouseDown(document.body);
  expect(screen.queryByRole('menu')).toBeNull();
});

it('opens account settings with the demo keyboard shortcut', () => {
  renderMenu();
  fireEvent.keyDown(document, { key: ',', ctrlKey: true });
  expect(push).toHaveBeenCalledWith('/account');
});

it('signs out before returning to projects', async () => {
  renderMenu();
  await userEvent.click(screen.getByRole('button', { name: 'User menu' }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Logout' }));
  await waitFor(() => expect(push).toHaveBeenCalledWith('/projects'));
  expect(signOut).toHaveBeenCalledTimes(1);
});
