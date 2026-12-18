/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createDemoState } from '@/features/system-designer/demoData';
import { SystemLibrary } from '@/features/system-designer/SystemLibrary';

describe('SystemLibrary', () => {
  it('filters current-project systems live and exposes both create entry points', () => {
    const onCreate = jest.fn();
    render(
      <SystemLibrary
        state={createDemoState()}
        scope="current"
        query=""
        category="All"
        selectedId="combat"
        onScopeChange={jest.fn()}
        onQueryChange={jest.fn()}
        onCategoryChange={jest.fn()}
        onSelectSystem={jest.fn()}
        onSelectTemplate={jest.fn()}
        onCreate={onCreate}
        onAgentImport={jest.fn()}
        onTemplateImport={jest.fn()}
        onReset={jest.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'System Designer' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Combat System' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(screen.getByRole('button', { name: 'Combat System' })).getByText('1 reference')).toBeTruthy();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search systems' }), {
      target: { value: 'economy' },
    });
    expect(screen.getByRole('searchbox', { name: 'Search systems' })).toBeTruthy();

    const createButtons = screen.getAllByRole('button', { name: 'New system' });
    expect(createButtons).toHaveLength(2);
    fireEvent.click(createButtons[1]);
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it('shows personal and shared templates as read-only library items', () => {
    const onScopeChange = jest.fn();
    const { rerender } = render(
      <SystemLibrary
        state={createDemoState()}
        scope="mine"
        query=""
        category="All"
        selectedId={null}
        onScopeChange={onScopeChange}
        onQueryChange={jest.fn()}
        onCategoryChange={jest.fn()}
        onSelectSystem={jest.fn()}
        onSelectTemplate={jest.fn()}
        onCreate={jest.fn()}
        onAgentImport={jest.fn()}
        onTemplateImport={jest.fn()}
        onReset={jest.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Tactical Combat Starter' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Daily Quest Pack' })).toBeNull();

    rerender(
      <SystemLibrary
        state={createDemoState()}
        scope="shared"
        query=""
        category="All"
        selectedId={null}
        onScopeChange={onScopeChange}
        onQueryChange={jest.fn()}
        onCategoryChange={jest.fn()}
        onSelectSystem={jest.fn()}
        onSelectTemplate={jest.fn()}
        onCreate={jest.fn()}
        onAgentImport={jest.fn()}
        onTemplateImport={jest.fn()}
        onReset={jest.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Daily Quest Pack' })).toBeTruthy();
    expect(screen.getByText('Read-only · Import to edit')).toBeTruthy();
  });

  it('offers an actionable empty state when filters have no matches', () => {
    render(
      <SystemLibrary
        state={createDemoState()}
        scope="current"
        query="not-a-system"
        category="All"
        selectedId={null}
        onScopeChange={jest.fn()}
        onQueryChange={jest.fn()}
        onCategoryChange={jest.fn()}
        onSelectSystem={jest.fn()}
        onSelectTemplate={jest.fn()}
        onCreate={jest.fn()}
        onAgentImport={jest.fn()}
        onTemplateImport={jest.fn()}
        onReset={jest.fn()}
      />,
    );

    expect(screen.getByText('No systems match these filters.')).toBeTruthy();
    expect(screen.getByText('Try another name or category.')).toBeTruthy();
  });
});
