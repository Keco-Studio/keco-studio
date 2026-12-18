/** @jest-environment jsdom */

import React, { type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLevelDesignData } from '@/features/level-design/hooks/useLevelDesignData';

const service = {
  listProjects: jest.fn().mockResolvedValue([]),
  getProjectRole: jest.fn().mockResolvedValue('owner'),
  listDrafts: jest.fn().mockResolvedValue([]),
  loadDraft: jest.fn(),
  createDraft: jest.fn(),
  renameDraft: jest.fn(),
  deleteDraft: jest.fn(),
  createPage: jest.fn(),
  duplicatePage: jest.fn(),
  renamePage: jest.fn(),
  deletePage: jest.fn(),
  reorderPages: jest.fn(),
};

jest.mock('@/lib/SupabaseContext', () => ({ useSupabase: () => ({}) }));
jest.mock('@/lib/contexts/AuthContext', () => ({
  useAuth: () => ({ userProfile: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' } }),
}));
jest.mock('@/features/level-design/services/levelDesignService', () => ({
  createLevelDesignService: () => service,
}));

describe('useLevelDesignData project id guard', () => {
  beforeEach(() => {
    Object.values(service).forEach((value) => value.mockClear());
  });

  it('does not query project-scoped tables for a virtual project id', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );

    renderHook(() => useLevelDesignData('storyboard-system', ''), { wrapper });

    await waitFor(() => expect(service.listProjects).toHaveBeenCalledTimes(1));
    expect(service.getProjectRole).not.toHaveBeenCalled();
    expect(service.listDrafts).not.toHaveBeenCalled();
  });
});
