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
    expect(html).toContain('@media (prefers-reduced-motion:reduce)');
    expect(html).toContain('animation:none!important');
    expect(html).toContain("'push-in':'push'");
    expect(html).toContain("s.effects.includes('camera-shake')");
    expect(html).toContain("motion.matches?'none'");
    expect(html).toContain('s.durationSeconds*1000');
    expect(html).toContain('if(!s.branches.length){finish();return}');
    expect(html).toContain('const next=automatic.targetShotId||board.shots[index+1]?.id');
    expect(html).toContain('if(branch.targetShotId&&shots.has(branch.targetShotId))play(branch.targetShotId)');
  });

  it('embeds only resolved Storyboard media in the self-contained player', () => {
    const content = parseStoryboardContent({
      version: 1,
      name: 'Illustrated scene',
      directorNotes: '',
      dialogue: [],
      source: null,
      characters: [{
        id: 'visitor', name: 'Visitor', appearance: 'Blue coat',
        reference: { path: 'project/storyboards/file/characters/visitor.png', mimeType: 'image/png' },
      }],
      shots: [{
        id: 'door', sourceRowId: null, scene: 'Door', speaker: 'Visitor', dialogue: 'Hello',
        durationSeconds: 1, cameraMovement: 'static', effects: [], branches: [],
        artwork: { path: 'project/storyboards/file/shots/door.png', mimeType: 'image/png' },
        visibleCharacterIds: ['visitor'],
      }],
    });

    const html = renderStoryboardHtml(content, {
      assetDataUrls: new Map([
        ['project/storyboards/file/characters/visitor.png', 'data:image/png;base64,portrait'],
        ['project/storyboards/file/shots/door.png', 'data:image/png;base64,scene'],
      ]),
    });

    expect(html).toContain('data:image/png;base64,portrait');
    expect(html).toContain('data:image/png;base64,scene');
    expect(html).toContain('id="art"');
    expect(html).toContain('<div class="dialog"><div class="actors" id="actors"></div><b id="speaker">');
  });
});
