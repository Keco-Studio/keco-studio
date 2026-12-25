import { storyboardCharacterReferencePrompt } from './prompts';
import { parseStoryboardContent } from './schema';

describe('Character reference prompts', () => {
  it('requests a fully rendered colored character with facial, hair and clothing details', () => {
    const content = parseStoryboardContent({
      version: 1,
      name: 'Portrait',
      characters: [{ id: 'rain', name: '小雨', appearance: '一个漂亮高挑有着金色波浪头发的美女' }],
    });

    const prompt = storyboardCharacterReferencePrompt(content, 'rain');

    expect(prompt).toMatch(/full.color/i);
    expect(prompt).toMatch(/facial features/i);
    expect(prompt).toMatch(/hair.*clothing details/i);
    expect(prompt).toContain('一个漂亮高挑有着金色波浪头发的美女');
    expect(prompt).toContain('transparent');
    expect(prompt).toContain('full-body');
  });
});
