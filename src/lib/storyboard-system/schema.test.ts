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

  it('preserves editable shot presentation fields after validation', () => {
    const input = structuredClone(valid);
    input.shots[0].durationSeconds = 12;
    input.shots[0].cameraMovement = 'pan-left';
    input.shots[0].effects = ['camera-shake'];

    expect(parseStoryboardContent(input).shots[0]).toMatchObject({
      durationSeconds: 12,
      cameraMovement: 'pan-left',
      effects: ['camera-shake'],
    });
  });

  it('preserves a shared Script character link across save validation', () => {
    const parsed = parseStoryboardContent({
      ...valid,
      characters: [{
        id: 'lin', name: 'Lin', appearance: 'Blue coat',
        scriptCharacterId: '66666666-6666-4666-8666-666666666666',
      }],
    });

    expect(parsed.characters[0]).toHaveProperty('scriptCharacterId', '66666666-6666-4666-8666-666666666666');
  });
});
