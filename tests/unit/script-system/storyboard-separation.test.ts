import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), 'utf8');

describe('Script and Storyboard product separation', () => {
  it('embeds Storyboard presentation without importing demo algorithms', () => {
    const shell = read('src/components/script-system/ScriptSplitView.tsx');
    expect(shell).toMatch(/ScriptStoryboardView/);
    expect(shell).not.toMatch(/txScript|scNodes|scParse|D\.docs/);
  });

  it('keeps production Storyboard services outside Script presentation files', () => {
    const view = read('src/components/script-system/ScriptStoryboardView.tsx');
    expect(view).not.toMatch(/from\(['"]storyboards['"]\)|\.rpc\(/);
    expect(view).toMatch(/useScriptStoryboard/);
  });
});
