import { storyboardCharacterReferencePrompt } from './prompts';
import { parseStoryboardContent } from './schema';

describe('Character reference prompts', () => {
  it('requests a fully rendered colored character with facial, hair and clothing details', () => {
    const content = parseStoryboardContent({
      version: 1,
      name: 'Portrait',
      characters: [{ id: 'rain', name: 'Rain', appearance: 'A tall woman with wavy golden hair' }],
    });

    const prompt = storyboardCharacterReferencePrompt(content, 'rain');

    expect(prompt).toMatch(/full.color/i);
    expect(prompt).toMatch(/facial features/i);
    expect(prompt).toMatch(/hair.*clothing details/i);
    expect(prompt).toContain('A tall woman with wavy golden hair');
    expect(prompt).toContain('transparent');
    expect(prompt).toContain('full-body');
  });
});
