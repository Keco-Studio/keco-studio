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
  it('uses a shared Script portrait when the storyboard has no generated reference', () => {
    render(<StoryboardStage storyboardId="board-1" content={{
      ...content, characters: [{ ...content.characters[0], reference: undefined }],
    }} {...{ characterPortraits: { Lin: '/api/script-character-profiles/lin/portrait?assetId=portrait-1' } }} />);
    expect(screen.getByAltText('Lin').getAttribute('src')).toBe('/api/script-character-profiles/lin/portrait?assetId=portrait-1');
  });

  beforeEach(() => {
    jest.useFakeTimers();
    installMatchMedia(false);
  });

  afterEach(() => {
    cleanup();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('renders private artwork directly with a single dialogue layer and no embedded player', () => {
    const { container } = render(<StoryboardStage storyboardId="board-1" content={content} />);

    expect(screen.getByAltText('Guest room artwork').getAttribute('src')).toBe(
      '/api/storyboards/board-1/export?shotImageId=door',
    );
    expect(screen.getAllByText('The lock is warm.')).toHaveLength(1);
    expect(screen.getAllByAltText('Lin')).toHaveLength(1);
    expect(container.querySelector('iframe')).toBeNull();
    act(() => jest.advanceTimersByTime(10_000));
    expect(screen.queryByText('Playback complete')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replay' })).toBeNull();
  });

  it('anchors the cast to the speaker panel so portraits stay above growing dialogue and choices', () => {
    render(<StoryboardStage storyboardId="board-1" content={{
      ...content,
      shots: [{
        ...content.shots[0],
        dialogue: 'The lock is warm.\nSomeone was here just a moment ago.',
        branches: [{ choiceText: 'Open the door', targetShotId: 'hall' }],
      }, content.shots[1]],
    }} />);

    const cast = screen.getByLabelText('Characters on stage');
    const speaker = screen.getByText('Lin', { selector: 'strong' });
    expect(cast.parentElement).toBe(speaker.parentElement);
    expect(cast.contains(screen.getByAltText('Lin'))).toBe(true);
    expect(cast.parentElement?.contains(screen.getByRole('button', { name: 'Open the door' }))).toBe(true);
  });

  it('waits for a choice and continues playback along its nonadjacent target', () => {
    const branching: StoryboardContent = {
      ...content,
      shots: [
        { ...content.shots[0], branches: [
          { choiceText: 'Take the stairs', targetShotId: 'stairs' },
          { choiceText: 'Wait in the hall', targetShotId: 'hall' },
        ] },
        content.shots[1],
        { ...content.shots[2], branches: [{ choiceText: '', targetShotId: 'hall' }] },
      ],
    };
    render(<StoryboardStage storyboardId="board-1" content={branching} />);

    fireEvent.click(screen.getByRole('button', { name: 'Play Storyboard' }));
    act(() => jest.advanceTimersByTime(10_000));
    expect(screen.getByRole('button', { name: 'Pause Storyboard' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Shot 1' }).getAttribute('aria-current')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Take the stairs' }));
    expect(screen.getByRole('button', { name: 'Shot 3' }).getAttribute('aria-current')).toBe('true');
    expect(screen.getByText('There you are.')).toBeTruthy();
    expect(screen.queryByText('The lock is warm.')).toBeNull();
    act(() => jest.advanceTimersByTime(1_000));
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Pause Storyboard' }));
    fireEvent.click(screen.getByRole('button', { name: 'Shot 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Wait in the hall' }));
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');
    expect(screen.getByText('Footsteps stop.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Play Storyboard' })).toBeTruthy();
  });

  it('uses an uploaded backdrop when no generated artwork exists', () => {
    const withBackdrop: StoryboardContent = {
      ...content,
      shots: [{
        ...content.shots[0],
        artwork: undefined,
        backdrop: { path: '/private/backdrop.png', mimeType: 'image/png' },
        branches: [],
      }],
    };
    render(<StoryboardStage storyboardId="board-1" content={withBackdrop} />);

    expect(screen.getByAltText('Guest room artwork').getAttribute('src')).toBe(
      '/api/storyboards/board-1/export?shotImageId=door',
    );
    expect(screen.queryByText('Scene artwork has not been generated')).toBeNull();
  });

  it('starts on the first shot and navigates previous, next, and the shot strip', () => {
    render(<StoryboardStage storyboardId="board-1" content={content} />);

    expect(screen.getByRole('button', { name: 'Shot 1' }).getAttribute('aria-current')).toBe('true');
    expect(screen.getByText('The lock is warm.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Next shot' }));
    expect(screen.getByText('Footsteps stop.')).toBeTruthy();
    expect(screen.getByText('Scene artwork has not been generated')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Previous shot' }));
    expect(screen.getByText('The lock is warm.')).toBeTruthy();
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
    expect(screen.getByText('Footsteps stop.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Pause Storyboard' }));
    act(() => jest.advanceTimersByTime(2_000));
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Follow the sound' }));
    expect(screen.getByText('There you are.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Shot 3' }).getAttribute('aria-current')).toBe('true');
  });

  it('stops on a shot with no exit and does not advance a textual choice without a target', () => {
    const noExit: StoryboardContent = {
      ...content,
      shots: [
        { ...content.shots[0], branches: [] },
        content.shots[1],
      ],
    };
    const { rerender } = render(<StoryboardStage storyboardId="board-1" content={noExit} />);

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

  it('applies persisted camera and effect animations and renders authenticated strip thumbnails', () => {
    render(<StoryboardStage storyboardId="board-1" content={content} />);

    const artwork = screen.getByAltText('Guest room artwork');
    expect((artwork.parentElement as HTMLElement).style.animationName).toBe('storyboardPushIn');
    expect((artwork.parentElement?.parentElement as HTMLElement).style.animationName).toContain('storyboardFadeIn');
    expect(screen.getByAltText('Guest room thumbnail').getAttribute('src')).toBe(
      '/api/storyboards/board-1/export?shotImageId=door',
    );
  });

  it('keeps navigation usable while reduced motion removes stage animation', () => {
    installMatchMedia(true);
    render(<StoryboardStage storyboardId="board-1" content={content} />);

    const artwork = screen.getByAltText('Guest room artwork');
    expect((artwork.parentElement as HTMLElement).style.animationName).toBe('none');
    expect((artwork.parentElement?.parentElement as HTMLElement).style.animationName).toBe('none');
    fireEvent.click(screen.getByRole('button', { name: 'Play Storyboard' }));
    act(() => jest.advanceTimersByTime(3_000));
    expect(screen.getByText('Footsteps stop.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Shot 2' }).getAttribute('aria-current')).toBe('true');
  });
});
