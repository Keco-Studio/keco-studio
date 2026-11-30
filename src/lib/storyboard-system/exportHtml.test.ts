import { renderStoryboardHtml } from './exportHtml';
import { parseStoryboardContent } from './schema';

describe('Storyboard HTML export', () => {
  it('escapes dialogue as data and retains interactive branch playback', () => {
    const content = parseStoryboardContent({
      version: 1,
      name: 'Branching scene',
      directorNotes: '',
      dialogue: [],
      characters: [],
      source: null,
      shots: [
        {
          id: 'start', sourceRowId: null, scene: 'Hall', speaker: 'Narrator',
          dialogue: '</script><script>alert(1)</script>', durationSeconds: 1,
          cameraMovement: 'static', effects: [],
          branches: [{ choiceText: 'Continue', targetShotId: 'end' }],
        },
        {
          id: 'end', sourceRowId: null, scene: 'Door', speaker: 'Visitor',
          dialogue: 'Hello', durationSeconds: 1, cameraMovement: 'static', effects: [], branches: [],
        },
      ],
    });

    const html = renderStoryboardHtml(content);

    expect(html).not.toContain('</script><script>alert(1)</script>');
    expect(html).toContain('Continue');
    expect(html).toContain('play(board.shots[0].id)');
  });
});
