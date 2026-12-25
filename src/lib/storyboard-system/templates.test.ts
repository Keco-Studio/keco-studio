import { createTemplateSnapshot } from './templates';
import { parseStoryboardContent } from './schema';

describe('Storyboard template snapshots', () => {
  it('removes source identity and generated media while applying fixed shot presentation', () => {
    const content = parseStoryboardContent({
      version: 1,
      name: 'Original',
      directorNotes: 'Slow tension',
      dialogue: [],
      source: {
        libraryId: '11111111-1111-4111-8111-111111111111',
        dialogueVersion: '1', flowVersion: '1', fingerprint: '1',
      },
      characters: [{
        id: 'a', name: 'A', appearance: 'Blue coat',
        reference: { path: 'a.png', mimeType: 'image/png' },
        scriptCharacterId: '66666666-6666-4666-8666-666666666666',
      }],
      shots: [{
        id: 'shot', sourceRowId: 'row', scene: 'Hall', speaker: 'A', dialogue: 'Hi',
        durationSeconds: 3, cameraMovement: 'static', effects: ['fade-in'], branches: [],
        artwork: { path: 'shot.png', mimeType: 'image/png' },
      }],
    });

    const snapshot = createTemplateSnapshot(content, 'Door template');

    expect(snapshot).toMatchObject({
      name: 'Door template',
      source: null,
      characters: [{ id: 'a', name: 'A', appearance: 'Blue coat' }],
      shots: [{ durationSeconds: 3, cameraMovement: 'static', effects: ['fade-in'] }],
    });
    expect(snapshot.characters[0].reference).toBeUndefined();
    expect(snapshot.characters[0].scriptCharacterId).toBeUndefined();
    expect(snapshot.shots[0].artwork).toBeUndefined();
  });
});
