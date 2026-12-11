import { parseStoryboardContent } from './schema';

describe('Storyboard content contract', () => {
  const valid = {
    version: 1 as const,
    name: 'Opening',
    directorNotes: '',
    dialogue: [],
    characters: [],
    source: null,
    shots: [
      {
        id: 'shot-1',
        sourceRowId: 'row-1',
        scene: 'Hall',
        speaker: 'Narrator',
        dialogue: 'A knock.',
        durationSeconds: 3,
        cameraMovement: 'push-in',
        effects: ['fade-in'],
        branches: [],
      },
    ],
  };

  it('rejects a branch whose target is not in the same Storyboard', () => {
    const input = structuredClone(valid);
    input.shots[0].branches = [{ choiceText: 'Open', targetShotId: 'missing' }];

    expect(() => parseStoryboardContent(input)).toThrow(
      'Branch targets must reference a shot in this Storyboard',
    );
  });

  it('rejects duplicate shot identities', () => {
    const input = structuredClone(valid);
    input.shots.push({ ...input.shots[0], sourceRowId: 'row-2' });

    expect(() => parseStoryboardContent(input)).toThrow(
      'Shot identities must be unique',
    );
  });
});
