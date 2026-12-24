/** @jest-environment jsdom */

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { StoryboardRow } from '@/lib/storyboard-system/storyboardService';

let params = { projectId: 'project-id', storyboardId: 'storyboard-id' };
const replace = jest.fn();
const fetchMock = jest.fn();
const router = { replace };

jest.mock('next/navigation', () => ({
  useParams: () => params,
  useRouter: () => router,
}));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, ...props }: React.ComponentProps<'a'>) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

import StoryboardFilePage from '@/app/(dashboard)/storyboard-system/[projectId]/[storyboardId]/page';
import StoryboardProjectPage from '@/app/(dashboard)/storyboard-system/[projectId]/page';
import StoryboardLandingPage from '@/app/(dashboard)/storyboard-system/page';

const board = (overrides: Partial<StoryboardRow> = {}): StoryboardRow => ({
  id: 'storyboard-id',
  project_id: 'project-id',
  folder_id: null,
  name: 'Rainy Manor',
  source_script_library_id: 'library-id',
  source_version: null,
  source_fingerprint: null,
  content: {} as StoryboardRow['content'],
  revision: 1,
  created_by: 'user-id',
  created_at: '2026-12-25T00:00:00.000Z',
  updated_at: '2026-12-25T00:00:00.000Z',
  ...overrides,
});

const response = (status: number, body?: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: jest.fn().mockResolvedValue(body),
}) as unknown as Response;

function queueAuthorizedSource(storyboard = board()) {
  fetchMock
    .mockResolvedValueOnce(response(200, { storyboard }))
    .mockResolvedValueOnce(response(200, {
      id: storyboard.source_script_library_id,
      project_id: storyboard.project_id,
      document_export_type: 'script',
      source_document_id: 'document-id',
    }))
    .mockResolvedValueOnce(response(200, { member: true }));
}

async function expectRecovery(projectId = 'project-id') {
  await screen.findByRole('heading', { name: 'Storyboard needs its source Script' });
  expect(screen.getByText('Rainy Manor')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open Script workspace' }).getAttribute('href'))
    .toBe(`/script-system/${projectId}`);
  expect(replace).not.toHaveBeenCalled();
}

describe('legacy Storyboard routes', () => {
  beforeEach(() => {
    cleanup();
    params = { projectId: 'project-id', storyboardId: 'storyboard-id' };
    replace.mockReset();
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('redirects an authorized legacy board to its canonical Script Board URL', async () => {
    queueAuthorizedSource();

    render(<StoryboardFilePage />);

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith('/script-system/project-id/script/library-id?view=board');
    });
  });

  it('recovers rather than redirecting when the legacy board project does not match', async () => {
    queueAuthorizedSource(board({ project_id: 'other-project' }));

    render(<StoryboardFilePage />);

    await expectRecovery('other-project');
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/libraries/'))).toBe(false);
  });

  it('recovers without guessing a library when the board has no source', async () => {
    fetchMock.mockResolvedValueOnce(response(200, {
      storyboard: board({ source_script_library_id: null }),
    }));

    render(<StoryboardFilePage />);

    await expectRecovery();
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/libraries/'))).toBe(false);
  });

  it.each([403, 404])('recovers without guessing when its source library returns %i', async (status) => {
    fetchMock
      .mockResolvedValueOnce(response(200, { storyboard: board() }))
      .mockResolvedValueOnce(response(status, { error: 'hidden' }));

    render(<StoryboardFilePage />);

    await expectRecovery();
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/script-workspace/'))).toBe(false);
  });

  it.each([
    ['another project', { project_id: 'other-project', document_export_type: 'script', source_document_id: 'document-id' }],
    ['a non-Script library', { project_id: 'project-id', document_export_type: 'table', source_document_id: 'document-id' }],
    ['no source document', { project_id: 'project-id', document_export_type: 'script', source_document_id: null }],
  ])('recovers when the linked library reports %s', async (_label, library) => {
    fetchMock
      .mockResolvedValueOnce(response(200, { storyboard: board() }))
      .mockResolvedValueOnce(response(200, library));

    render(<StoryboardFilePage />);

    await expectRecovery();
  });

  it('recovers when the source document is no longer a Script workspace member', async () => {
    fetchMock
      .mockResolvedValueOnce(response(200, { storyboard: board() }))
      .mockResolvedValueOnce(response(200, {
        project_id: 'project-id',
        document_export_type: 'script',
        source_document_id: 'document-id',
      }))
      .mockResolvedValueOnce(response(200, { member: false }));

    render(<StoryboardFilePage />);

    await expectRecovery();
  });

  it.each([
    ['a network failure', () => Promise.reject(new Error('offline'))],
    ['a temporary source response', () => Promise.resolve(response(503))],
    ['a malformed successful source response', () => Promise.resolve(response(200, undefined))],
  ])('offers Retry instead of recovery after %s', async (_label, sourceResponse) => {
    fetchMock.mockResolvedValueOnce(response(200, { storyboard: board() }));
    fetchMock.mockImplementationOnce(sourceResponse);

    render(<StoryboardFilePage />);

    expect((await screen.findByRole('alert')).textContent)
      .toBe('Unable to verify this Storyboard right now.');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Open Script workspace' })).toBeNull();
  });

  it('offers Retry when a successful membership response is malformed', async () => {
    fetchMock
      .mockResolvedValueOnce(response(200, { storyboard: board() }))
      .mockResolvedValueOnce(response(200, {
        project_id: 'project-id',
        document_export_type: 'script',
        source_document_id: 'document-id',
      }))
      .mockResolvedValueOnce(response(200, undefined));

    render(<StoryboardFilePage />);

    expect((await screen.findByRole('alert')).textContent)
      .toBe('Unable to verify this Storyboard right now.');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('retries a temporary source failure and redirects after verification succeeds', async () => {
    fetchMock
      .mockResolvedValueOnce(response(200, { storyboard: board() }))
      .mockResolvedValueOnce(response(503));

    render(<StoryboardFilePage />);

    await screen.findByRole('alert');
    queueAuthorizedSource();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    });
    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith('/script-system/project-id/script/library-id?view=board');
    });
  });

  it('redirects root and project legacy routes into Script', async () => {
    const root = render(<StoryboardLandingPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/script-system'));
    root.unmount();

    replace.mockReset();
    render(<StoryboardProjectPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/script-system/project-id'));
  });
});
