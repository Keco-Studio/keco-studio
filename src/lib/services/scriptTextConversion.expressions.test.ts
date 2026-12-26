import { resolveScriptTextForImport } from './scriptTextConversion';
import { compileStoryTable } from '@/lib/story-ir/tableCompiler';
import { buildScriptDialogueBlocks } from '@/lib/script-system/scriptDialogueBlocks';
import { completeLlm } from '@/lib/agent/llm-client';

jest.mock('@/lib/agent/llm-client', () => ({ completeLlm: jest.fn() }));

const source = [
  'Lin（Smiles）：11111',
  'Rain（Laughs）：Hello',
  'O1: Start a conversation (jump O1)',
  'O2: Watch silently (jump O2)',
  'O1 branch [O1 | Start a conversation]',
  'Lin（Speaks gently）：Is your umbrella broken?',
  'O1A: Offer an umbrella (jump O1A)',
  'O1B: Offer reassurance (jump O1B)',
  'O1A branch [O1A | Offer an umbrella]',
  '*Laughs happily*',
  'Rain: Hello, hello! Ha ha ha!',
  'O1B branch [O1B | Offer reassurance]',
  'Lin: Take your time and stay in the shelter.',
  'O2 branch [O2 | Watch silently]',
  'Rain: This is terrible.',
].join('\n');

describe('Script expression import', () => {
  it('uses the deterministic import path for explicit cue and branch syntax', async () => {
    jest.mocked(completeLlm).mockClear();
    const result = await resolveScriptTextForImport(source);
    expect(result.fallback).toBe(false);
    expect(result.document.nodes[0]).toMatchObject({ type: 'narration', speaker: 'Lin', content: 'Smiles' });
    expect(result.document.nodes[1]).toMatchObject({ type: 'dialogue', speaker: 'Lin', content: '11111' });
    expect(completeLlm).not.toHaveBeenCalled();
  });

  it('separates explicit speaker cues from speech without changing nested branch choices', async () => {
    const result = await resolveScriptTextForImport(source, { trustedScriptSyntax: true });
    const table = compileStoryTable(result.document);
    const values = table.rows.map((row) => Object.fromEntries(table.columns.map((column, index) => [column, row[index]])));
    expect(values.slice(0, 4).map(({ Type, Name, Content }) => ({ Type, Name, Content }))).toEqual([
      { Type: '3', Name: 'Lin', Content: 'Smiles' },
      { Type: '1', Name: 'Lin', Content: '11111' },
      { Type: '3', Name: 'Rain', Content: 'Laughs' },
      { Type: '2', Name: 'Rain', Content: 'Hello' },
    ]);
    expect(values[3]).toMatchObject({ Option0: 'Start a conversation', Option0_Next: 'Jump O1', Option1: 'Watch silently', Option1_Next: 'Jump O2' });
    const branchCue = values.find((row) => row.Label === 'O1');
    expect(branchCue).toMatchObject({ Type: '3', Name: 'Lin', Content: 'Speaks gently' });
    const branchSpeech = values[values.indexOf(branchCue!) + 1];
    expect(branchSpeech).toMatchObject({
      Content: 'Is your umbrella broken?', Option0: 'Offer an umbrella', Option0_Next: 'Jump O1A', Option1: 'Offer reassurance', Option1_Next: 'Jump O1B',
    });
    const blocks = buildScriptDialogueBlocks(values.map((propertyValues, index) => ({
      id: `row-${index}`, libraryId: 'script', name: propertyValues.Name,
      rowIndex: index, propertyValues,
    })), { typeKey: 'Type', nameKey: 'Name', contentKey: 'Content' });
    expect(blocks[0]).toMatchObject({ speaker: 'Lin', action: 'Smiles', dialogue: '11111' });
    expect(blocks[1]).toMatchObject({ speaker: 'Rain', action: 'Laughs', dialogue: 'Hello' });
    expect(result.document.nodes.some((node) => node.content === 'Laughs happily' && !node.speaker)).toBe(true);
  });

  it.each(['Lin(Smiles): 11111', 'Lin：（Smiles）11111'])('recognizes explicit cue syntax %s', async (text) => {
    const result = await resolveScriptTextForImport(text, { trustedScriptSyntax: true });
    expect(result.document.nodes.map((node) => ({ type: node.type, speaker: node.speaker, content: node.content }))).toEqual([
      { type: 'narration', speaker: 'Lin', content: 'Smiles' },
      { type: 'dialogue', speaker: 'Lin', content: '11111' },
    ]);
  });

  it('leaves parentheses spoken inside the dialogue intact', async () => {
    const result = await resolveScriptTextForImport('Rain: This umbrella（bought yesterday）is broken.', { trustedScriptSyntax: true });
    expect(result.document.nodes).toHaveLength(1);
    expect(result.document.nodes[0]).toMatchObject({ type: 'dialogue', content: 'This umbrella（bought yesterday）is broken.' });
  });
});
