import { describe, expect, it } from '@jest/globals';
import {
  SCRIPT_CREATION_TEMPLATES,
  resolveScriptCreationTemplateSource,
} from './scriptCreationTemplates';

describe('scriptCreationTemplates', () => {
  it('allows exactly 10 MiB but rejects a multibyte template over the UTF-8 byte limit', () => {
    const template = SCRIPT_CREATION_TEMPLATES.find((candidate) => candidate.id === 'dialogue')!;
    const originalDescriptor = Object.getOwnPropertyDescriptor(template, 'sourceText')!;
    // U+20AC encodes to three UTF-8 bytes. These fixtures have the same
    // JavaScript length but sit on opposite sides of the byte boundary.
    const exactLimitSource = `${'€'.repeat(3_495_253)}a`;
    const overLimitSource = '€'.repeat(3_495_254);
    expect(exactLimitSource.length).toBe(overLimitSource.length);

    try {
      Object.defineProperty(template, 'sourceText', {
        ...originalDescriptor,
        value: exactLimitSource,
      });
      expect(resolveScriptCreationTemplateSource('dialogue')).toBe(exactLimitSource);

      Object.defineProperty(template, 'sourceText', {
        ...originalDescriptor,
        value: overLimitSource,
      });
      expect(() => resolveScriptCreationTemplateSource('dialogue')).toThrow('10 MB limit');
    } finally {
      Object.defineProperty(template, 'sourceText', originalDescriptor);
    }
  });
});
