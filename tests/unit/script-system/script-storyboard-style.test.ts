import { describe, expect, it, jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import postcss, { type PluginCreator } from 'postcss';

const localByDefault = jest.requireActual(
  'next/dist/compiled/postcss-modules-local-by-default',
) as PluginCreator<{ mode: 'pure' }>;
const filename = path.join(process.cwd(), 'src/components/script-system/ScriptStoryboardView.module.css');

describe('Script storyboard styles', () => {
  it('compiles every selector in CSS Modules pure mode', async () => {
    await expect(postcss([localByDefault({ mode: 'pure' })]).process(readFileSync(filename, 'utf8'), {
      from: filename,
    })).resolves.toEqual(expect.objectContaining({ css: expect.any(String) }));
  });

  it('styles the native file selector button to match the shot property panel', () => {
    const root = postcss.parse(readFileSync(filename, 'utf8'), { from: filename });
    const declarations = new Map<string, string>();

    root.walkRules(".propertySection input[type='file']::file-selector-button", (rule) => {
      rule.walkDecls((declaration) => declarations.set(declaration.prop, declaration.value));
    });

    expect(declarations.get('border')).toBe('0');
    expect(declarations.get('background')).toBe('#e0f2fe');
    expect(declarations.get('color')).toBe('#075985');
    expect(declarations.get('font')).toBe('inherit');
    expect(declarations.get('cursor')).toBe('pointer');
  });
});
