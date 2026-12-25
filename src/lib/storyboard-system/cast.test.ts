import { charactersAreReady, missingCharacterReferenceCount } from './cast';
import { parseStoryboardContent } from './schema';

describe('Storyboard cast readiness', () => {
  it('counts only characters without a saved project asset reference', () => {
    const content = parseStoryboardContent({
      version: 1,
      name: 'Cast',
      directorNotes: '',
      dialogue: [],
      source: null,
      shots: [],
      characters: [
        { id: 'a', name: 'A', appearance: 'Blue coat', reference: { path: 'a.png', mimeType: 'image/png' } },
        { id: 'b', name: 'B', appearance: 'Red coat' },
        { id: 'c', name: 'C', appearance: 'White coat', scriptCharacterId: '66666666-6666-4666-8666-666666666666' },
      ],
    });

    expect(missingCharacterReferenceCount(content)).toBe(1);
    expect(charactersAreReady(content)).toBe(false);
    expect(charactersAreReady({ ...content, characters: [] })).toBe(true);
  });
});
