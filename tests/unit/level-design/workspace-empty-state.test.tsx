/** @jest-environment jsdom */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { LevelDesignWorkspace } from '@/features/level-design/LevelDesignWorkspace';

const readLevelDesignProjectPreference = jest.fn();
const useLevelDesignData = jest.fn();

jest.mock('@/lib/level-design/projectPreference', () => ({
  readLevelDesignProjectPreference: () => readLevelDesignProjectPreference(),
  writeLevelDesignProjectPreference: jest.fn(),
}));
jest.mock('@/features/level-design/hooks/useLevelDesignData', () => ({
  useLevelDesignData: (...args: unknown[]) => useLevelDesignData(...args),
}));
jest.mock('@/features/level-design/hooks/useLevelDesignAutosave', () => ({
  useLevelDesignAutosave: () => ({
    status: 'saved',
    conflict: null,
    flush: jest.fn().mockResolvedValue(true),
    update: jest.fn(),
    discard: jest.fn(),
  }),
}));
jest.mock('@/features/level-design/hooks/useLevelDesignExport', () => ({
  useLevelDesignExport: () => ({
    status: 'idle',
    exportCurrent: jest.fn(),
    exportAll: jest.fn(),
  }),
}));

function levelDesignData(projects: Array<{ id: string; name: string }>) {
  const mutation = { mutate: jest.fn(), mutateAsync: jest.fn() };
  return {
    service: { savePage: jest.fn() },
    userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    projects: { data: projects },
    role: { data: 'owner' },
    drafts: { data: [] },
    detail: { data: undefined, refetch: jest.fn() },
    readOnly: false,
    createDraft: mutation,
    renameDraft: mutation,
    deleteDraft: mutation,
    createPage: mutation,
    duplicatePage: mutation,
    renamePage: mutation,
    deletePage: mutation,
    reorderPages: mutation,
  };
}

describe('Level Design empty workspace', () => {
  beforeEach(() => {
    readLevelDesignProjectPreference.mockReset().mockReturnValue(null);
    useLevelDesignData.mockReset().mockImplementation(() => levelDesignData([]));
  });

  it('shows the grid surface without a centered create-draft panel', () => {
    render(<LevelDesignWorkspace />);

    expect(screen.getByRole('region', { name: 'Level design editor' })).toBeTruthy();
    expect(screen.queryByText('Create a level draft')).toBeNull();
    expect(screen.queryByText('No draft open')).toBeNull();
  });

  it('replaces an inaccessible stored project with the first accessible project', async () => {
    readLevelDesignProjectPreference.mockReturnValue({
      projectId: '22222222-2222-4222-8222-222222222222',
      projectName: 'Removed project',
    });
    useLevelDesignData.mockImplementation(() => levelDesignData([
      { id: '11111111-1111-4111-8111-111111111111', name: 'Playable project' },
    ]));

    render(<LevelDesignWorkspace />);

    await waitFor(() => expect(useLevelDesignData).toHaveBeenLastCalledWith(
      '11111111-1111-4111-8111-111111111111',
      '',
    ));
  });
});
