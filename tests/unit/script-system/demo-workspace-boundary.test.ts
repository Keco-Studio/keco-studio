import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), 'utf8');

describe('Script workspace production boundary', () => {
  const productionFiles = [
    'src/components/script-system/ScriptDialogueView.tsx',
    'src/components/script-system/ScriptFlowView.tsx',
    'src/components/script-system/ScriptStoryboardView.tsx',
    'src/lib/script-system/scriptConversationModel.ts',
  ];

  for (const file of productionFiles) {
    it(`does not include demo-only identifiers in ${file}`, () => {
      const source = read(file);
      expect(source).not.toMatch(/\b(txScript|scNodes|scHtml|tkParse|sbShots)\b/);
    });
  }
});
