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

  it('groups Storyboard files by folder and creates a new file in the selected folder', async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), init });
      if (init?.method === 'POST') {
        return { ok: true, json: async () => ({ storyboard: { ...existing, id: '44444444-4444-4444-8444-444444444444', name: 'Rainy night' } }) } as Response;
      }
      return { ok: true, json: async () => ({ storyboards: [existing] }) } as Response;
    }) as jest.Mock;

    render(<StoryboardSidebar projectId="11111111-1111-4111-8111-111111111111" />);

    expect(await screen.findByRole('button', { name: 'Open Opening' })).toBeTruthy();
    expect(screen.getByText('Scenes')).toBeTruthy();
    expect(screen.queryByText('Script')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'New storyboard' }));
    fireEvent.change(screen.getByLabelText('Storyboard name'), { target: { value: 'Rainy night' } });
    fireEvent.change(screen.getByLabelText('Storyboard folder'), { target: { value: '22222222-2222-4222-8222-222222222222' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create storyboard' }));

    await waitFor(() => expect(push).toHaveBeenCalledWith(
      '/storyboard-system/11111111-1111-4111-8111-111111111111/44444444-4444-4444-8444-444444444444',
    ));
    const create = requests.find((request) => request.init?.method === 'POST');
    expect(JSON.parse(String(create?.init?.body))).toEqual({
      projectId: '11111111-1111-4111-8111-111111111111',
      folderId: '22222222-2222-4222-8222-222222222222',
      name: 'Rainy night',
    });
  });

  it('renames, moves, and confirms deletion through revision-aware file actions', async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), init });
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body));
        return { ok: true, json: async () => ({ storyboard: { ...existing, ...body, folder_id: body.folderId, revision: existing.revision + 1 } }) } as Response;
      }
      if (init?.method === 'DELETE') return { ok: true } as Response;
      return { ok: true, json: async () => ({ storyboards: [existing] }) } as Response;
    }) as jest.Mock;

    render(<StoryboardSidebar projectId="11111111-1111-4111-8111-111111111111" />);
    await screen.findByRole('button', { name: 'Open Opening' });
    fireEvent.click(screen.getByRole('button', { name: 'File actions for Opening' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename Opening' }));
    fireEvent.change(screen.getByLabelText('Rename Opening'), { target: { value: 'Door choice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));

    await waitFor(() => expect(requests.some((request) =>
      request.init?.method === 'PATCH'
      && JSON.parse(String(request.init.body)).name === 'Door choice')).toBe(true));

    fireEvent.click(await screen.findByRole('button', { name: 'File actions for Door choice' }));
    fireEvent.change(screen.getByLabelText('Move Door choice'), { target: { value: '' } });
    await waitFor(() => expect(requests.some((request) => {
      if (request.init?.method !== 'PATCH') return false;
      const body = JSON.parse(String(request.init.body));
      return body.name === 'Door choice' && body.folderId === null;
    })).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'File actions for Door choice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Door choice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Door choice permanently' }));
    await waitFor(() => expect(requests.some((request) => request.init?.method === 'DELETE')).toBe(true));
  });
});
