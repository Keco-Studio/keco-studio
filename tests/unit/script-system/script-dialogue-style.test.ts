import { describe, expect, it, jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import postcss, { type PluginCreator } from 'postcss';

const localByDefault = jest.requireActual(
  'next/dist/compiled/postcss-modules-local-by-default',
) as PluginCreator<{ mode: 'pure' }>;

describe('Script dialogue styles', () => {
  it('compiles every selector in CSS Modules pure mode', async () => {
    const filename = path.join(process.cwd(), 'src/components/script-system/ScriptDialogueView.module.css');
    const stylesheet = readFileSync(filename, 'utf8');

    await expect(postcss([localByDefault({ mode: 'pure' })]).process(stylesheet, {
      from: filename,
    })).resolves.toEqual(expect.objectContaining({ css: expect.any(String) }));
  });

  it('isolates the inline insert button from divider artwork', () => {
    const filename = path.join(process.cwd(), 'src/components/script-system/ScriptDialogueView.module.css');
    const root = postcss.parse(readFileSync(filename, 'utf8'), { from: filename });
    const declarations = new Map<string, string>();

    root.walkRules('.rowActions .insertBelow', (rule) => {
      rule.walkDecls((declaration) => declarations.set(declaration.prop, declaration.value));
    });

    expect(declarations.get('border')).toBe('0');
    expect(declarations.get('padding')).toBe('0');
    expect(declarations.get('overflow')).toBe('hidden');
    expect(declarations.get('box-shadow')).toBe('0 0 0 4px #fff');
  });
});
