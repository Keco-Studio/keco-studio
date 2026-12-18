/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TemplateControls } from './TemplateControls';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';

const content: StoryboardContent = {
  version: 1,
  name: 'Current shots',
  directorNotes: '',
  source: null,
  dialogue: [],
  characters: [],
  shots: [],
};

const template = {
  id: '77777777-7777-4777-8777-777777777777',
  project_id: '22222222-2222-4222-8222-222222222222',
  name: 'At the Door',
  content: { ...content, name: 'At the Door', directorNotes: 'Slow push in' },
};

describe('Storyboard template controls', () => {
  beforeEach(() => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ templates: [template] }),
    })) as jest.Mock;
  });

  it('confirms before a template replaces edited shots', async () => {
    const onLoad = jest.fn();
    render(<TemplateControls
      projectId={template.project_id}
      content={content}
      hasUnsavedChanges
      onLoad={onLoad}
      onMessage={jest.fn()}
    />);

    await screen.findByRole('option', { name: 'At the Door' });
    fireEvent.click(screen.getByRole('button', { name: 'Load template' }));
    expect(onLoad).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Replace current shots?' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Replace shots' }));
    await waitFor(() => expect(onLoad).toHaveBeenCalledWith(template.content));
  });
});
