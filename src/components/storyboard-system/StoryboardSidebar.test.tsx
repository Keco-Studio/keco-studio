/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const push = jest.fn();
jest.mock('next/navigation', () => ({
  usePathname: () => '/storyboard-system/11111111-1111-4111-8111-111111111111',
  useRouter: () => ({ push }),
}));
jest.mock('@/lib/contexts/AuthContext', () => ({
  useAuth: () => ({ userProfile: { id: 'user-1' } }),
}));
jest.mock('@/components/layout/hooks/useSidebarProjects', () => ({
  useSidebarProjects: () => ({
    projects: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Moon Harbor' }],
  }),
}));
jest.mock('@/components/layout/hooks/useSidebarFoldersLibraries', () => ({
  useSidebarFoldersLibraries: () => ({
    folders: [{
      id: '22222222-2222-4222-8222-222222222222',
      project_id: '11111111-1111-4111-8111-111111111111',
      parent_folder_id: null,
      name: 'Scenes',
    }],
  }),
}));

import { StoryboardSidebar } from './StoryboardSidebar';

const existing = {
  id: '33333333-3333-4333-8333-333333333333',
  project_id: '11111111-1111-4111-8111-111111111111',
  folder_id: '22222222-2222-4222-8222-222222222222',
  name: 'Opening',
  revision: 1,
  content: { shots: [{}, {}] },
  updated_at: '2026-11-30T00:00:00.000Z',
};

describe('Storyboard file browser', () => {
  beforeEach(() => {
    push.mockReset();
  });

  it('renders every Storyboard in one flat Script-style list', async () => {
    global.fetch = jest.fn(async () => {
      return { ok: true, json: async () => ({ storyboards: [existing] }) } as Response;
    }) as jest.Mock;

    render(<StoryboardSidebar projectId="11111111-1111-4111-8111-111111111111" />);

    expect(await screen.findByRole('button', { name: 'Open Opening' })).toBeTruthy();
    expect(screen.queryByText('Storyboard files')).toBeNull();
    expect(screen.queryByText('Scenes')).toBeNull();
    expect(screen.queryByText('Project storyboards')).toBeNull();
    expect(screen.queryByRole('button', { name: 'New storyboard' })).toBeNull();
  });

  it('exposes a Script-style Import entry that returns to the project import page', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ storyboards: [existing] }),
    })) as jest.Mock;

    render(<StoryboardSidebar projectId="11111111-1111-4111-8111-111111111111" />);
    await screen.findByRole('button', { name: 'Open Opening' });
    const importButton = screen.getByRole('button', { name: 'Import' });
    expect(importButton.querySelector('img')).toBeTruthy();
    fireEvent.click(importButton);

    expect(push).toHaveBeenCalledWith('/storyboard-system/11111111-1111-4111-8111-111111111111');
  });

  it('keeps only Delete in the Storyboard file actions', async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), init });
      if (init?.method === 'DELETE') return { ok: true } as Response;
      return { ok: true, json: async () => ({ storyboards: [existing] }) } as Response;
    }) as jest.Mock;

    render(<StoryboardSidebar projectId="11111111-1111-4111-8111-111111111111" />);
    await screen.findByRole('button', { name: 'Open Opening' });
    fireEvent.click(screen.getByRole('button', { name: 'File actions for Opening' }));
    expect(screen.queryByRole('button', { name: 'Rename Opening' })).toBeNull();
    expect(screen.queryByLabelText('Move Opening')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Opening' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Opening permanently' }));
    await waitFor(() => expect(requests.some((request) => request.init?.method === 'DELETE')).toBe(true));
  });
});
