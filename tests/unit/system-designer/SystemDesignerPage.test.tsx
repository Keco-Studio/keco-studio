/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { SystemDesignerPage } from '@/features/system-designer/SystemDesignerPage';
import { SYSTEM_DESIGNER_STORAGE_KEY } from '@/features/system-designer/storage';

describe('SystemDesignerPage', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.restoreAllMocks();
  });

  it('opens with seeded project systems and an inspectable four-tab detail', () => {
    render(<SystemDesignerPage />);

    expect(screen.getByRole('heading', { name: 'Combat System' })).toBeTruthy();
    expect(screen.getByText('Single-player tactical encounters')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Rules' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Relationships' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Templates & projects' })).toBeTruthy();
  });

  it('opens the creation flow in the workspace while keeping the system library visible', () => {
    render(<SystemDesignerPage />);

    fireEvent.click(screen.getAllByRole('button', { name: 'New system' })[0]);

    expect(screen.getByRole('main', { name: 'Create System Designer system' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'System Designer' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Create system' })).toBeNull();
  });

  it('edits and persists basic information while guarding dirty system switches', () => {
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    render(<SystemDesignerPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit basic information' }));
    fireEvent.change(screen.getByLabelText('System description'), {
      target: { value: 'Coordinates every encounter and outcome.' },
    });
    fireEvent.change(screen.getByLabelText('System category'), {
      target: { value: 'Foundation' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Currency System' }));

    expect(confirm).toHaveBeenCalledWith('Discard unsaved System Designer changes?');
    expect(screen.getByRole('heading', { name: 'Combat System' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(within(screen.getByRole('main', { name: 'System details' })).getByText('Coordinates every encounter and outcome.')).toBeTruthy();
    expect(within(screen.getByRole('main', { name: 'System details' })).getByText(/Foundation/)).toBeTruthy();
    const stored = window.localStorage.getItem(SYSTEM_DESIGNER_STORAGE_KEY) ?? '';
    expect(stored).toContain('Coordinates every encounter and outcome.');
  });

  it('shows dependency lists and the simplified architecture graph', () => {
    render(<SystemDesignerPage />);

    fireEvent.click(screen.getByRole('tab', { name: 'Relationships' }));
    expect(screen.getByRole('heading', { name: 'Depends on' })).toBeTruthy();
    expect(screen.getByText('Read final combat stats and level scaling.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Used by' })).toBeTruthy();
    expect(within(screen.getByRole('main', { name: 'System details' })).getByText('Quest System')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Graph view' }));
    expect(screen.getByRole('img', { name: 'Dependency graph for Combat System' })).toBeTruthy();
    expect(screen.getByText('CURRENT')).toBeTruthy();
  });

  it('edits dependency relationships from the read-only relationship view', () => {
    render(<SystemDesignerPage />);

    fireEvent.click(screen.getByRole('tab', { name: 'Relationships' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit relationships' }));
    fireEvent.click(screen.getByLabelText('Depends on Currency System'));
    fireEvent.change(screen.getByLabelText('Why Combat System depends on Currency System'), {
      target: { value: 'Pay encounter entry costs.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(within(screen.getByRole('main', { name: 'System details' })).getByText('Pay encounter entry costs.')).toBeTruthy();
  });

  it('finalizes a draft, saves it as a template, and exposes it in My templates', () => {
    render(<SystemDesignerPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Currency System' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finalize system' }));
    expect(within(screen.getByRole('main', { name: 'System details' })).getByText('Final')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save as template' }));
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'Economy Wallet Kit' } });
    fireEvent.change(screen.getByLabelText('Template category'), { target: { value: 'Core Gameplay' } });
    fireEvent.change(screen.getByLabelText('Template description'), { target: { value: 'Reusable wallet rules.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save template' }));

    fireEvent.click(screen.getByRole('tab', { name: /My templates/ }));
    expect(within(screen.getByRole('button', { name: 'Economy Wallet Kit' })).getByText('Core Gameplay')).toBeTruthy();
  });

  it('persists the selected current-project system across reloads', () => {
    const { unmount } = render(<SystemDesignerPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Currency System' }));
    expect(JSON.parse(window.localStorage.getItem(SYSTEM_DESIGNER_STORAGE_KEY) ?? '{}').state.selectedSystemId).toBe('currency');

    unmount();
    render(<SystemDesignerPage />);
    expect(screen.getByRole('heading', { name: 'Currency System' })).toBeTruthy();
  });

  it('imports a template through the shared wizard and creates a selected draft', () => {
    render(<SystemDesignerPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Import template' }));
    fireEvent.click(screen.getByRole('button', { name: 'Daily Quest Pack' }));
    const dialog = screen.getByRole('dialog', { name: 'Import a system template' });
    expect(within(dialog).getByText('1 dependency blueprint')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use this template' }));

    expect(screen.getByRole('heading', { name: 'Relationships' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next: Review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create system' }));

    expect(screen.getByRole('heading', { name: 'Daily Quest System Copy' })).toBeTruthy();
    expect(within(screen.getByRole('main', { name: 'System details' })).getByText('Draft')).toBeTruthy();
  });

  it('shares a finalized system as a read-only shared template copy', () => {
    render(<SystemDesignerPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Share system' }));
    const dialog = screen.getByRole('dialog', { name: 'Share Combat System?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Share system' }));
    fireEvent.click(screen.getByRole('tab', { name: /Shared with me/ }));

    expect(screen.getByRole('button', { name: 'Combat System — shared copy' })).toBeTruthy();
  });

  it('names inbound references before deleting and removes broken links after confirmation', () => {
    render(<SystemDesignerPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete system' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete Combat System?' });
    expect(within(dialog).getByText(/Quest System/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete system' }));

    expect(screen.queryByRole('button', { name: 'Combat System' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Quest System' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Relationships' }));
    expect(screen.queryByText('Complete defeat and encounter objectives.')).toBeNull();
  });
});
