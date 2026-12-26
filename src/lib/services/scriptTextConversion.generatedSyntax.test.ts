jest.mock('@/lib/agent/llm-client', () => ({ completeLlm: jest.fn() }));

import { completeLlm } from '@/lib/agent/llm-client';
import { resolveScriptTextForImport } from './scriptTextConversion';

const prefixed = [
  'Title: **Frostfang Pass**',
  'Cole: Fall back with me.',
  'O1: Protect the civilians (jump O1)',
  'O2: Break out for help (jump O2)',
  'Branch: O1 branch [O1 | Protect the civilians]',
  'Cole: I will cover the retreat.',
  '(Jump Oend)',
  'Branch: O2 branch [O2 | Break out for help]',
  'Lieutenant: Reinforcements are here.',
  '(Jump Oend)',
  'Oend merge [Oend | The battle continues]',
  '*Braziers still burn along the walls.*',
].join('\n');
const incomplete = prefixed.slice(0, prefixed.lastIndexOf('\n'));

beforeEach(() => jest.mocked(completeLlm).mockReset());

describe('Agent-generated Script syntax', () => {
  it('removes copied format labels without turning titles or branch declarations into dialogue', async () => {
    jest.mocked(completeLlm).mockResolvedValue(prefixed.replace('Oend merge', 'Merge: Oend merge'));

    const result = await resolveScriptTextForImport('Foreign forces attack the empire', { creativeExpansion: true });

    expect(result.fallback).toBe(false);
    expect(result.attempts).toBe(1);
    expect(result.scriptText).toBe(prefixed.replace(/^Title: |^Branch: /gm, ''));
    expect(result.document.nodes[0]).toMatchObject({ type: 'scene', content: 'Frostfang Pass' });
    expect(result.document.nodes.filter(node => node.speaker).map(node => node.speaker)).toEqual(['Cole', 'Cole', 'Lieutenant']);
    expect(result.document.nodes.flatMap(node => node.options).map(option => [option.text, option.target])).toEqual([
      ['Protect the civilians', 'O1'], ['Break out for help', 'O2'],
    ]);
    expect(result.document.nodes.find(node => node.label === 'Oend')?.content).toBe('Braziers still burn along the walls.');
  });

  it('tells the repair request which terminal merge is missing story content', async () => {
    jest.mocked(completeLlm).mockResolvedValueOnce(incomplete).mockResolvedValueOnce(prefixed);

    const result = await resolveScriptTextForImport('Foreign forces attack the empire', { creativeExpansion: true });

    expect(result.fallback).toBe(false);
    expect(result.attempts).toBe(2);
    const repairMessages = jest.mocked(completeLlm).mock.calls[1][0];
    expect(repairMessages.at(-1)?.content).toContain('Oend');
    expect(repairMessages.at(-1)?.content).toMatch(/content/i);
    expect(result.document.nodes.find(node => node.label === 'Oend')?.content).toBe('Braziers still burn along the walls.');
  });

  it('retains safe validation diagnostics when both generated responses are invalid', async () => {
    jest.mocked(completeLlm).mockResolvedValue(incomplete);

    const result = await resolveScriptTextForImport('Foreign forces attack the empire', { creativeExpansion: true });

    expect(result.fallback).toBe(true);
    expect(result.validationError).toContain('Oend');
    expect(result.document.nodes.map(node => node.content)).toEqual(['Foreign forces attack the empire']);
  });

  it('does not rewrite format-like text in a strict imported document', async () => {
    jest.mocked(completeLlm).mockResolvedValue(prefixed);

    const result = await resolveScriptTextForImport(prefixed);

    expect(result.fallback).toBe(true);
    expect(result.document.nodes.map(node => node.content)).toEqual(prefixed.split('\n'));
  });

  it('preserves ordinary dialogue by speakers named Title, Branch or Merge', async () => {
    const dialogue = 'Title: The gate is open.\nBranch: Follow me.\nMerge: We are safe.';
    jest.mocked(completeLlm).mockResolvedValue(dialogue);

    const result = await resolveScriptTextForImport('Write a scene.', { creativeExpansion: true });

    expect(result.fallback).toBe(false);
    expect(result.scriptText).toBe(dialogue);
    expect(result.document.nodes.map(node => node.speaker)).toEqual(['Title', 'Branch', 'Merge']);
  });

  it('does not expose provider error details as Script validation diagnostics', async () => {
    jest.mocked(completeLlm).mockRejectedValue(new Error('provider-private-details'));

    const result = await resolveScriptTextForImport('Write a scene.', { creativeExpansion: true });

    expect(result.fallback).toBe(true);
    expect(result.validationError).toBeUndefined();
  });
});
