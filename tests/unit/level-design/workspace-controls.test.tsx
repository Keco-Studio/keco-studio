/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { DraftSidebar } from '@/features/level-design/components/DraftSidebar';
import { PageStrip } from '@/features/level-design/components/PageStrip';
import { createEmptyLevelDesignScene } from '@/features/level-design/model/scene';

const draft = {
  id: 'draft-1', projectId: 'project-1', name: 'Harbor Blockout', createdBy: 'user-1',
  createdAt: '2026-12-02T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
};
const page = {
  id: 'page-1', draftId: 'draft-1', name: 'Level 1', position: 0,
  scene: createEmptyLevelDesignScene(), revision: 1,
  createdAt: '2026-12-02T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
};

describe('Level Design workspace controls', () => {
  it('creates a named draft and selects existing drafts', () => {
    const onCreateDraft = jest.fn();
    const onSelectDraft = jest.fn();
    render(<DraftSidebar
      projects={[{ id: 'project-1', name: 'RPG' }]}
      projectId="project-1"
      drafts={[draft]}
      activeDraftId=""
      readOnly={false}
      onProjectChange={jest.fn()}
      onSelectDraft={onSelectDraft}
      onCreateDraft={onCreateDraft}
      onRenameDraft={jest.fn()}
      onDeleteDraft={jest.fn()}
    />);

    fireEvent.change(screen.getByRole('textbox', { name: 'New draft name' }), { target: { value: 'Dungeon Route' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create level draft' }));
    fireEvent.click(screen.getByRole('button', { name: 'Harbor Blockout' }));

    expect(onCreateDraft).toHaveBeenCalledWith('Dungeon Route');
    expect(onSelectDraft).toHaveBeenCalledWith('draft-1');
  });

  it('keeps page mutation controls disabled for viewers', () => {
    render(<PageStrip
      pages={[page]}
      activePageId="page-1"
      readOnly
      onSelectPage={jest.fn()}
      onCreatePage={jest.fn()}
      onDuplicatePage={jest.fn()}
      onRenamePage={jest.fn()}
      onDeletePage={jest.fn()}
      onReorderPages={jest.fn()}
    />);

    expect(screen.getByRole('button', { name: 'Add page' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Duplicate page' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Delete page' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('tab', { name: 'Level 1' }).getAttribute('aria-selected')).toBe('true');
  });
});
