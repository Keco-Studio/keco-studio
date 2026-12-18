import { storyboardContinuity } from './continuity';
import { parseStoryboardContent } from './schema';

describe('Storyboard branch continuity', () => {
  it('uses author branch order and finds the nearest illustrated ancestor', () => {
    const content = parseStoryboardContent({
      version: 1,
      name: 'Branches',
      directorNotes: '',
      dialogue: [],
      characters: [],
      source: null,
      shots: [
        {
          id: 'start', sourceRowId: null, scene: 'Hall', speaker: 'A', dialogue: 'Choose',
          durationSeconds: 3, cameraMovement: 'static', effects: [],
          backdrop: { path: 'hall.png', mimeType: 'image/png' },
          branches: [
            { choiceText: 'Open', targetShotId: 'door' },
            { choiceText: 'Wait', targetShotId: 'wait' },
          ],
        },
        {
          id: 'wait', sourceRowId: null, scene: 'Hall', speaker: 'A', dialogue: 'Wait',
          durationSeconds: 3, cameraMovement: 'static', effects: [], branches: [],
        },
        {
          id: 'door', sourceRowId: null, scene: 'Hall', speaker: 'B', dialogue: 'Hello',
          durationSeconds: 3, cameraMovement: 'static', effects: [], branches: [],
        },
      ],
    });

    const continuity = storyboardContinuity(content);

    expect(continuity.order.map((shot) => shot.id)).toEqual(['start', 'door', 'wait']);
    expect(continuity.context('door')).toEqual({
      beats: ['Hall / A / Choose / Open'],
      referenceId: 'start',
    });
  });
});
