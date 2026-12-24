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
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    installMatchMedia(false);
    fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => '<!doctype html><html><body>Loaded authenticated shot</body></html>',
    } as Response);
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
  });

  afterEach(() => {
    cleanup();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    Reflect.deleteProperty(globalThis, 'fetch');
  });

  it('loads authenticated shot HTML into a sandboxed inline frame instead of navigating to an attachment', async () => {
    render(<StoryboardStage storyboardId="board-1" content={content} />);

    const frame = await screen.findByTitle('Guest room · Lin · The lock is warm.');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/storyboards/board-1/export?shotId=door',
      expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) }),
    );
    expect(frame.getAttribute('src')).toBeNull();
    expect(frame.getAttribute('srcdoc')).toContain('Loaded authenticated shot');
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
  });

  it('starts on the first shot and navigates previous, next, and the shot strip', async () => {
    render(<StoryboardStage storyboardId="board-1" content={content} />);

    expect(screen.getByRole('button', { name: 'Shot 1' }).getAttribute('aria-current')).toBe('true');
    expect(await screen.findByTitle('Guest room · Lin · The lock is warm.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Next shot' }));
    await screen.findByTitle('Hallway · Narrator · Footsteps stop.');
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Previous shot' }));
    await screen.findByTitle('Guest room · Lin · The lock is warm.');
    expect(screen.getByRole('button', { name: 'Shot 1' }).getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Shot 3' }));
    await screen.findByTitle('Stairwell · Lin · There you are.');
    expect(screen.getByText('There you are.')).toBeTruthy();
  });

  it('plays by persisted duration, pauses, and follows automatic and choice branches', async () => {
    render(<StoryboardStage storyboardId="board-1" content={content} />);
    await screen.findByTitle('Guest room · Lin · The lock is warm.');

    fireEvent.click(screen.getByRole('button', { name: 'Play Storyboard' }));
    act(() => jest.advanceTimersByTime(2_999));
    expect(screen.getByRole('button', { name: 'Shot 1' }).getAttribute('aria-current')).toBe('true');
    act(() => jest.advanceTimersByTime(1));
    await screen.findByTitle('Hallway · Narrator · Footsteps stop.');
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Pause Storyboard' }));
    act(() => jest.advanceTimersByTime(2_000));
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Follow the sound' }));
    await screen.findByTitle('Stairwell · Lin · There you are.');
    expect(screen.getByRole('button', { name: 'Shot 3' }).getAttribute('aria-current')).toBe('true');
  });

  it('stops on a shot with no exit and does not advance a textual choice without a target', async () => {
    const noExit: StoryboardContent = {
      ...content,
      shots: [
        { ...content.shots[0], branches: [] },
        content.shots[1],
      ],
    };
    const { rerender } = render(<StoryboardStage storyboardId="board-1" content={noExit} />);
    await screen.findByTitle('Guest room · Lin · The lock is warm.');

    fireEvent.click(screen.getByRole('button', { name: 'Play Storyboard' }));
    act(() => jest.advanceTimersByTime(3_000));
    expect(screen.getByRole('button', { name: 'Shot 1' }).getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('button', { name: 'Play Storyboard' })).toBeTruthy();

    const untargetedChoice: StoryboardContent = {
      ...content,
      shots: [
        { ...content.shots[0], branches: [{ choiceText: 'Wait here', targetShotId: null }] },
        content.shots[1],
      ],
    };
    rerender(<StoryboardStage storyboardId="board-1" content={untargetedChoice} />);
    fireEvent.click(screen.getByRole('button', { name: 'Wait here' }));
    expect(screen.getByRole('button', { name: 'Shot 1' }).getAttribute('aria-current')).toBe('true');
  });

  it('applies persisted camera and effect animations and renders authenticated strip thumbnails', async () => {
    render(<StoryboardStage storyboardId="board-1" content={content} />);

    const frame = await screen.findByTitle('Guest room · Lin · The lock is warm.');
    expect((frame.parentElement as HTMLElement).style.animationName).toBe('storyboardPushIn');
    expect((frame.parentElement?.parentElement as HTMLElement).style.animationName).toContain('storyboardFadeIn');
    expect(screen.getByAltText('Guest room thumbnail').getAttribute('src')).toBe(
      '/api/storyboards/board-1/export?shotImageId=door',
    );
  });

  it('keeps navigation usable while reduced motion removes stage animation', async () => {
    installMatchMedia(true);
    render(<StoryboardStage storyboardId="board-1" content={content} />);

    const frame = await screen.findByTitle('Guest room · Lin · The lock is warm.');
    expect((frame.parentElement as HTMLElement).style.animationName).toBe('none');
    expect((frame.parentElement?.parentElement as HTMLElement).style.animationName).toBe('none');
    fireEvent.click(screen.getByRole('button', { name: 'Play Storyboard' }));
    act(() => jest.advanceTimersByTime(3_000));
    await screen.findByTitle('Hallway · Narrator · Footsteps stop.');
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');
  });
});
