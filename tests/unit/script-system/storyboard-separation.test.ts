import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), 'utf8');

describe('Script and Storyboard product separation', () => {
  it('keeps the Script split view limited to Dialogue and Flow Chart', () => {
    const source = read('src/components/script-system/ScriptSplitView.tsx');

    expect(source).not.toMatch(/ShotScriptPanel|script-shot-generation/);
    expect(source).not.toMatch(/>Preview<|>Characters<|>Shot Script</);
    expect(source).not.toMatch(/storyboard-system/);
  });

  it('removes Script-owned Storyboard UI, APIs, and domain modules', () => {
    const removed = [
      'src/components/script-system/ShotScriptPanel.tsx',
      'src/components/script-system/ShotScriptPanel.module.css',
      'src/components/script-system/CharacterCards.tsx',
      'src/components/script-system/ReuseBackdrop.tsx',
      'src/app/api/script-shot-generation/route.ts',
      'src/lib/script-system/shotScript.ts',
      'src/lib/script-system/shotCast.ts',
      'src/lib/script-system/shotContinuity.ts',
      'src/lib/script-system/shotPrompts.ts',
      'src/lib/server/shotGeneration.ts',
      'src/lib/server/shotArtwork.ts',
      'scripts/serve-conversation-preview.ts',
    ];

    for (const relativePath of removed) {
      expect(fs.existsSync(path.join(root, relativePath))).toBe(false);
    }
  });
});
