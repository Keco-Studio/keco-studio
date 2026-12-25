jest.mock('@/lib/agent/llm-client', () => ({ completeLlm: jest.fn() }));

import { completeLlm } from '@/lib/agent/llm-client';
import { resolveScriptTextForImport } from './scriptTextConversion';

const prefixed = [
  'Title: **霜牙关**',
  '霍沉: 随我撤离。',
  'O1: 掩护百姓 (jump O1)',
  'O2: 突围求援 (jump O2)',
  'Branch: O1 branch [O1 | 掩护百姓]',
  '霍沉: 我来断后。',
  '(Jump Oend)',
  'Branch: O2 branch [O2 | 突围求援]',
  '副将: 援军来了。',
  '(Jump Oend)',
  'Oend merge [Oend | 战火未熄]',
  '*城墙上的火盆仍在燃烧。*',
].join('\n');
const incomplete = prefixed.slice(0, prefixed.lastIndexOf('\n'));

beforeEach(() => jest.mocked(completeLlm).mockReset());

describe('Agent-generated Script syntax', () => {
  it('removes copied format labels without turning titles or branch declarations into dialogue', async () => {
    jest.mocked(completeLlm).mockResolvedValue(prefixed.replace('Oend merge', 'Merge: Oend merge'));

    const result = await resolveScriptTextForImport('国外攻打帝国', { creativeExpansion: true });

    expect(result.fallback).toBe(false);
    expect(result.attempts).toBe(1);
    expect(result.scriptText).toBe(prefixed.replace(/^Title: |^Branch: /gm, ''));
    expect(result.document.nodes[0]).toMatchObject({ type: 'scene', content: '霜牙关' });
    expect(result.document.nodes.filter(node => node.speaker).map(node => node.speaker)).toEqual(['霍沉', '霍沉', '副将']);
    expect(result.document.nodes.flatMap(node => node.options).map(option => [option.text, option.target])).toEqual([
      ['掩护百姓', 'O1'], ['突围求援', 'O2'],
    ]);
    expect(result.document.nodes.find(node => node.label === 'Oend')?.content).toBe('城墙上的火盆仍在燃烧。');
  });

  it('tells the repair request which terminal merge is missing story content', async () => {
    jest.mocked(completeLlm).mockResolvedValueOnce(incomplete).mockResolvedValueOnce(prefixed);

    const result = await resolveScriptTextForImport('国外攻打帝国', { creativeExpansion: true });

    expect(result.fallback).toBe(false);
    expect(result.attempts).toBe(2);
    const repairMessages = jest.mocked(completeLlm).mock.calls[1][0];
    expect(repairMessages.at(-1)?.content).toContain('Oend');
    expect(repairMessages.at(-1)?.content).toMatch(/content/i);
    expect(result.document.nodes.find(node => node.label === 'Oend')?.content).toBe('城墙上的火盆仍在燃烧。');
  });

  it('retains safe validation diagnostics when both generated responses are invalid', async () => {
    jest.mocked(completeLlm).mockResolvedValue(incomplete);

    const result = await resolveScriptTextForImport('国外攻打帝国', { creativeExpansion: true });

    expect(result.fallback).toBe(true);
    expect(result.validationError).toContain('Oend');
    expect(result.document.nodes.map(node => node.content)).toEqual(['国外攻打帝国']);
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
