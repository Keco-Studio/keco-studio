import { resolveScriptTextForImport } from './scriptTextConversion';
import { compileStoryTable } from '@/lib/story-ir/tableCompiler';
import { buildScriptDialogueBlocks } from '@/lib/script-system/scriptDialogueBlocks';
import { completeLlm } from '@/lib/agent/llm-client';

jest.mock('@/lib/agent/llm-client', () => ({ completeLlm: jest.fn() }));

const source = [
  '林野（Smiles）：11111',
  '小雨（笑了）：你好',
  'O1: 主动搭话 (jump O1)',
  'O2: 沉默旁观 (jump O2)',
  'O1 branch [O1 | 主动搭话]',
  '林野（语气温和）：是伞坏掉了吗？',
  'O1A: 主动借伞 (jump O1A)',
  'O1B: 温柔宽慰 (jump O1B)',
  'O1A branch [O1A | 主动借伞]',
  '*开心地笑*',
  '小雨: 你好你好 哈哈哈哈哈',
  'O1B branch [O1B | 温柔宽慰]',
  '林野: 那先别急，安心在亭里躲雨。',
  'O2 branch [O2 | 沉默旁观]',
  '小雨: 这下真的糟了。',
].join('\n');

describe('Script expression import', () => {
  it('uses the deterministic import path for explicit cue and branch syntax', async () => {
    jest.mocked(completeLlm).mockClear();
    const result = await resolveScriptTextForImport(source);
    expect(result.fallback).toBe(false);
    expect(result.document.nodes[0]).toMatchObject({ type: 'narration', speaker: '林野', content: 'Smiles' });
    expect(result.document.nodes[1]).toMatchObject({ type: 'dialogue', speaker: '林野', content: '11111' });
    expect(completeLlm).not.toHaveBeenCalled();
  });

  it('separates explicit speaker cues from speech without changing nested branch choices', async () => {
    const result = await resolveScriptTextForImport(source, { trustedScriptSyntax: true });
    const table = compileStoryTable(result.document);
    const values = table.rows.map((row) => Object.fromEntries(table.columns.map((column, index) => [column, row[index]])));
    expect(values.slice(0, 4).map(({ Type, Name, Content }) => ({ Type, Name, Content }))).toEqual([
      { Type: '3', Name: '林野', Content: 'Smiles' },
      { Type: '1', Name: '林野', Content: '11111' },
      { Type: '3', Name: '小雨', Content: '笑了' },
      { Type: '2', Name: '小雨', Content: '你好' },
    ]);
    expect(values[3]).toMatchObject({ Option0: '主动搭话', Option0_Next: 'Jump O1', Option1: '沉默旁观', Option1_Next: 'Jump O2' });
    const branchCue = values.find((row) => row.Label === 'O1');
    expect(branchCue).toMatchObject({ Type: '3', Name: '林野', Content: '语气温和' });
    const branchSpeech = values[values.indexOf(branchCue!) + 1];
    expect(branchSpeech).toMatchObject({
      Content: '是伞坏掉了吗？', Option0: '主动借伞', Option0_Next: 'Jump O1A', Option1: '温柔宽慰', Option1_Next: 'Jump O1B',
    });
    const blocks = buildScriptDialogueBlocks(values.map((propertyValues, index) => ({
      id: `row-${index}`, libraryId: 'script', name: propertyValues.Name,
      rowIndex: index, propertyValues,
    })), { typeKey: 'Type', nameKey: 'Name', contentKey: 'Content' });
    expect(blocks[0]).toMatchObject({ speaker: '林野', action: 'Smiles', dialogue: '11111' });
    expect(blocks[1]).toMatchObject({ speaker: '小雨', action: '笑了', dialogue: '你好' });
    expect(result.document.nodes.some((node) => node.content === '开心地笑' && !node.speaker)).toBe(true);
  });

  it.each(['林野(Smiles): 11111', '林野：（Smiles）11111'])('recognizes explicit cue syntax %s', async (text) => {
    const result = await resolveScriptTextForImport(text, { trustedScriptSyntax: true });
    expect(result.document.nodes.map((node) => ({ type: node.type, speaker: node.speaker, content: node.content }))).toEqual([
      { type: 'narration', speaker: '林野', content: 'Smiles' },
      { type: 'dialogue', speaker: '林野', content: '11111' },
    ]);
  });

  it('leaves parentheses spoken inside the dialogue intact', async () => {
    const result = await resolveScriptTextForImport('小雨: 这把伞（昨天刚买的）坏了。', { trustedScriptSyntax: true });
    expect(result.document.nodes).toHaveLength(1);
    expect(result.document.nodes[0]).toMatchObject({ type: 'dialogue', content: '这把伞（昨天刚买的）坏了。' });
  });
});
