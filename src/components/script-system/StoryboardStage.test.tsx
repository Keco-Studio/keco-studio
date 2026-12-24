/** @jest-environment jsdom */

import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';
import { StoryboardStage } from './StoryboardStage';

const content: StoryboardContent = {
  version: 1,
  name: 'Rainy Manor',
  directorNotes: '',
  dialogue: [],
  source: null,
  characters: [{
    id: 'lin',
    name: 'Lin',
    appearance: 'A detective in a blue coat.',
    reference: { path: '/project/storyboards/board/lin.png', mimeType: 'image/png' },
  }],
  shots: [
    {
      id: 'door', sourceRowId: 'row-1', scene: 'Guest room', speaker: 'Lin',
      dialogue: 'The lock is warm.', durationSeconds: 3, cameraMovement: 'push-in',
      effects: ['fade-in'], visibleCharacterIds: ['lin'],
      artwork: { path: '/project/storyboards/board/door.png', mimeType: 'image/png' },
      branches: [{ choiceText: '', targetShotId: null }],
    },
    {
      id: 'hall', sourceRowId: 'row-2', scene: 'Hallway', speaker: 'Narrator',
      dialogue: 'Footsteps stop.', durationSeconds: 2, cameraMovement: 'static', effects: [],
      branches: [{ choiceText: 'Follow the sound', targetShotId: 'stairs' }],
    },
    {
      id: 'stairs', sourceRowId: 'row-3', scene: 'Stairwell', speaker: 'Lin',
      dialogue: 'There you are.', durationSeconds: 1, cameraMovement: 'pan-left',
      effects: ['camera-shake'], branches: [],
    },
  ],
};

function installMatchMedia(reducedMotion: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: jest.fn((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? reducedMotion : false,
      media: query,
      onchange: null,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });
}

describe('StoryboardStage', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    installMatchMedia(false);
  });

  afterEach(() => {
    cleanup();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('starts on the first shot and navigates previous, next, and the shot strip', () => {
    render(<StoryboardStage storyboardId="board-1" content={content} />);

    expect(screen.getByRole('button', { name: 'Shot 1' }).getAttribute('aria-current')).toBe('true');
    expect(screen.getByTitle('Guest room · Lin · The lock is warm.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Next shot' }));
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Previous shot' }));
    expect(screen.getByRole('button', { name: 'Shot 1' }).getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Shot 3' }));
    expect(screen.getByText('There you are.')).toBeTruthy();
  });

  it('plays by persisted duration, pauses, and follows automatic and choice branches', () => {
    render(<StoryboardStage storyboardId="board-1" content={content} />);

    fireEvent.click(screen.getByRole('button', { name: 'Play Storyboard' }));
    act(() => jest.advanceTimersByTime(2_999));
    expect(screen.getByRole('button', { name: 'Shot 1' }).getAttribute('aria-current')).toBe('true');
    act(() => jest.advanceTimersByTime(1));
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Pause Storyboard' }));
    act(() => jest.advanceTimersByTime(2_000));
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Follow the sound' }));
    expect(screen.getByRole('button', { name: 'Shot 3' }).getAttribute('aria-current')).toBe('true');
  });

  it('keeps navigation usable while reduced motion removes stage animation', () => {
    installMatchMedia(true);
    render(<StoryboardStage storyboardId="board-1" content={content} />);

    expect(screen.getByRole('region', { name: 'Storyboard stage' }).getAttribute('data-reduced-motion'))
      .toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Play Storyboard' }));
    act(() => jest.advanceTimersByTime(3_000));
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');
  });
});
