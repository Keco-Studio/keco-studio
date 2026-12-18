/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
jest.mock('@/components/layout/hooks/useSidebarFoldersLibraries', () => ({
  useSidebarFoldersLibraries: () => ({
    isLoading: false,
    folders: [{ id: '22222222-2222-4222-8222-222222222222', name: 'Scenes' }],
    libraries: [
      { id: '33333333-3333-4333-8333-333333333333', name: 'Opening Script', document_export_type: 'script' },
      { id: '44444444-4444-4444-8444-444444444444', name: 'Characters', document_export_type: 'table' },
    ],
  }),
}));

import { StoryboardImportView } from './StoryboardImportView';

it('uses the selected Script name and imports into the project root without extra fields', async () => {
  global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (init?.method === 'POST') {
      return {
        ok: true,
        json: async () => ({ storyboard: { id: '55555555-5555-4555-8555-555555555555' } }),
      } as Response;
    }
    return {
      ok: true,
      json: async () => ({ rows: [{ id: 'row-1', values: { Name: 'Visitor', Content: 'A letter for you.' } }] }),
    } as Response;
  }) as jest.Mock;

  render(<StoryboardImportView projectId="11111111-1111-4111-8111-111111111111" projectName="Moon Harbor" />);

  expect(screen.getByRole('region', { name: 'Script preview' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Saved Script'), { target: { value: '33333333-3333-4333-8333-333333333333' } });
  expect(await screen.findByText('A letter for you.')).toBeTruthy();
  expect(screen.queryByLabelText('Storyboard name')).toBeNull();
  expect(screen.queryByLabelText('Storyboard folder')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Import Script' }));

  await waitFor(() => expect(push).toHaveBeenCalledWith(
    '/storyboard-system/11111111-1111-4111-8111-111111111111/55555555-5555-4555-8555-555555555555',
  ));
  const create = (global.fetch as jest.Mock).mock.calls.find(([, init]) => init?.method === 'POST');
  expect(JSON.parse(String(create?.[1]?.body))).toEqual({
    projectId: '11111111-1111-4111-8111-111111111111',
    folderId: null,
    name: 'Opening Script',
    scriptLibraryId: '33333333-3333-4333-8333-333333333333',
  });
});
