/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { createDemoState } from '@/features/system-designer/demoData';
import { SystemWizard } from '@/features/system-designer/SystemWizard';
import type { SystemDraft } from '@/features/system-designer/model';

describe('SystemWizard', () => {
  it('simulates AI rule generation after basic information and keeps the result editable', async () => {
    const onCreate = jest.fn();
    render(
      <SystemWizard
        mode="manual"
        systems={createDemoState().systems}
        onCreate={onCreate}
        onCancel={jest.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText('System name'), { target: { value: 'Boss Combat' } });
    fireEvent.change(screen.getByLabelText('Applicable scope'), { target: { value: 'Multi-phase bosses' } });
    fireEvent.change(screen.getByLabelText('System description'), { target: { value: 'Coordinates boss phases.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next: AI rules' }));

    expect(screen.getByRole('heading', { name: 'Generate structured rules' })).toBeTruthy();
    expect(screen.getByText(/Demo generation only/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Generate rules with AI' }));
    expect(await screen.findByRole('heading', { name: 'Rules ready' }, { timeout: 4000 })).toBeTruthy();
    expect((screen.getByLabelText('Trigger conditions') as HTMLTextAreaElement).value).toContain('Boss Combat');

    fireEvent.change(screen.getByLabelText('Trigger conditions'), { target: { value: 'Start during phase one.' } });
    expect((screen.getByLabelText('Trigger conditions') as HTMLTextAreaElement).value).toBe('Start during phase one.');
  });

  it('gates the manual four-step flow on a unique non-empty name', async () => {
    const onCreate = jest.fn();
    render(
      <SystemWizard
        mode="manual"
        systems={createDemoState().systems}
        onCreate={onCreate}
        onCancel={jest.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Basic information' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next: AI rules' }).hasAttribute('disabled')).toBe(true);

    fireEvent.change(screen.getByLabelText('System name'), { target: { value: 'Combat System' } });
    expect(screen.getByText('A system with this name already exists.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('System name'), { target: { value: 'Boss Combat' } });
    fireEvent.change(screen.getByLabelText('Applicable scope'), { target: { value: 'Multi-phase bosses' } });
    fireEvent.change(screen.getByLabelText('System description'), { target: { value: 'Coordinates boss phases.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next: AI rules' }));

    expect(screen.getByRole('heading', { name: 'Generate structured rules' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Generate rules with AI' }));
    await screen.findByRole('heading', { name: 'Rules ready' }, { timeout: 4000 });
    fireEvent.change(screen.getByLabelText('Trigger conditions'), { target: { value: 'Boss combat starts.' } });
    fireEvent.change(screen.getByLabelText('Effects and state changes'), { target: { value: 'Advance phases.' } });
    fireEvent.change(screen.getByLabelText('Parameters and ranges'), { target: { value: 'Three phases.' } });
    fireEvent.change(screen.getByLabelText('Boundaries and exceptions'), { target: { value: 'Final phase cannot reset.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next: Relationships' }));

    expect(screen.getByRole('heading', { name: 'Relationships' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Currency System' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByLabelText('Depends on Attributes & Level'));
    fireEvent.change(screen.getByLabelText('Why Boss Combat depends on Attributes & Level'), {
      target: { value: 'Read boss stats.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Next: Review' }));

    expect(screen.getByRole('heading', { name: 'Review and create' })).toBeTruthy();
    expect(screen.getByText('4 rule sections')).toBeTruthy();
    expect(screen.getByText('1 dependency')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create system' }));

    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Boss Combat',
      applicableScope: 'Multi-phase bosses',
      dependencies: [{ systemId: 'attributes', purpose: 'Read boss stats.' }],
    }));
  });

  it('starts Agent imports on editable prefilled rule content with empty relationships', () => {
    const onCreate = jest.fn();
    render(
      <SystemWizard
        mode="agent"
        systems={createDemoState().systems}
        onCreate={onCreate}
        onCancel={jest.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Generate structured rules' })).toBeTruthy();
    expect(screen.getByText('Agent draft loaded. Review or edit each rule before continuing.')).toBeTruthy();
    expect((screen.getByLabelText('Trigger conditions') as HTMLTextAreaElement).value).toContain('runner enters');

    fireEvent.click(screen.getByRole('button', { name: 'Next: Relationships' }));
    expect(screen.getAllByRole('checkbox').every((input) => !(input as HTMLInputElement).checked)).toBe(true);
  });

  it('starts template imports at relationships with snapshot data intact', () => {
    const initialDraft: SystemDraft = {
      name: 'Imported Tactical Combat',
      category: 'Core Gameplay',
      applicableScope: 'Tactical encounters',
      description: 'Imported from a template.',
      rules: {
        triggers: 'Start an encounter.',
        effects: 'Resolve turns.',
        parameters: '20 turns.',
        boundaries: 'Draws are allowed.',
      },
      baseSystemId: null,
      dependencies: [],
    };

    render(
      <SystemWizard
        mode="template"
        systems={createDemoState().systems}
        initialDraft={initialDraft}
        onCreate={jest.fn()}
        onCancel={jest.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Relationships' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next: Review' }));
    expect(screen.getByText('Imported Tactical Combat')).toBeTruthy();
    expect(screen.getByText('4 rule sections')).toBeTruthy();
  });
});
