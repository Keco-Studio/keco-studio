jest.mock('@/lib/agent/llm-client', () => ({ completeLlm: jest.fn() }));

import { completeLlm } from '@/lib/agent/llm-client';
import { tryParseExplicitStory } from '@/lib/story-plan/explicitParser';
import { resolveScriptTextForImport } from './scriptTextConversion';

const generated = [
  'Hero: Which way into the fortress?',
  'O1: Cross the bridge (jump O1)',
  'O2: Climb the wall (jump O2)',
  'O1 branch [O1 | Cross the bridge]',
  'Hero: The bridge is clear.',
  '(Jump Oend)',
  'O2 branch [O2 | Climb the wall]',
  'Hero: The wall is clear.',
  '(Jump Oend)',
  'Oend merge [Oend | Confrontation]',
  'Hero: The villain has a hostage.',
  'O1: Charge ($courage+=1; jump NextA)',
  'O2: Negotiate (jump NextB)',
  'NextA branch [NextA | Charge]',
  'Hero: Drop your weapon!',
  'NextB branch [NextB | Negotiate]',
  'Hero: Let the hostage go.',
].join('\n');

beforeEach(() => jest.mocked(completeLlm).mockReset());

describe('Agent-generated choice identifiers', () => {
  it('repairs reused choice IDs without changing dialogue, commands or jump targets', async () => {
    jest.mocked(completeLlm).mockResolvedValue(generated);

    const result = await resolveScriptTextForImport('Write a hero defeating a villain', { creativeExpansion: true });

    expect(result.fallback).toBe(false);
    expect(result.attempts).toBe(1);
    expect(completeLlm).toHaveBeenCalledTimes(1);
    expect(result.scriptText).toBe(generated
      .replace('O1: Charge', 'O1_2: Charge')
      .replace('O2: Negotiate', 'O2_2: Negotiate'));
    expect(result.document.nodes.flatMap(node => node.options).map(option => [option.text, option.target])).toEqual([
      ['Cross the bridge', 'O1'], ['Climb the wall', 'O2'],
      ['Charge', 'NextA'], ['Negotiate', 'NextB'],
    ]);
    expect(result.document.nodes.flatMap(node => node.options).find(option => option.text === 'Charge')?.commands)
      .toEqual([expect.objectContaining({ variable: 'courage', operator: '+=', value: 1 })]);
    const plan = tryParseExplicitStory(result.source)!;
    expect(plan.choices.map(choice => choice.id)).toEqual(['O1', 'O2', 'O1_2', 'O2_2']);
  });

  it('reserves later choice IDs and preserves choices sharing a destination', async () => {
    const candidate = generated.replace(
      'O2: Negotiate (jump NextB)',
      'O2: Negotiate (jump NextB)\nO1_2: Distract (jump NextB)',
    );
    jest.mocked(completeLlm).mockResolvedValue(candidate);

    const result = await resolveScriptTextForImport('Write a fortress adventure.', { creativeExpansion: true });

    expect(result.fallback).toBe(false);
    expect(result.scriptText).toContain('O1_3: Charge ($courage+=1; jump NextA)');
    expect(result.scriptText).toContain('O1_2: Distract (jump NextB)');
    expect(result.document.nodes.flatMap(node => node.options).filter(option => option.target === 'NextB')
      .map(option => option.text)).toEqual(['Negotiate', 'Distract']);
    const choiceIds = tryParseExplicitStory(result.source)!.choices.map(choice => choice.id);
    expect(new Set(choiceIds).size).toBe(5);
  });

  it('keeps repaired identifiers within the 64-character syntax limit', async () => {
    const identifier = `O${'a'.repeat(63)}`;
    jest.mocked(completeLlm).mockResolvedValue(generated.replace(/^O1:/gm, `${identifier}:`));

    const result = await resolveScriptTextForImport('Write a fortress adventure.', { creativeExpansion: true });

    expect(result.fallback).toBe(false);
    const choiceIds = tryParseExplicitStory(result.source)!.choices.map(choice => choice.id);
    expect(new Set(choiceIds).size).toBe(4);
    expect(choiceIds.every(identifier => /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(identifier))).toBe(true);
  });

  it.each([
    ['missing targets', generated.replace('jump NextA', 'jump Missing')],
    ['duplicate branch declarations', `${generated}\nNextA branch [NextA | Another ending]\nHero: Stop.`],
  ])('still rejects %s rather than persisting an invalid story', async (_name, candidate) => {
    jest.mocked(completeLlm).mockResolvedValue(candidate);

    const result = await resolveScriptTextForImport('Write a hero defeating a villain', { creativeExpansion: true });

    expect(result.fallback).toBe(true);
    expect(result.document.nodes.map(node => node.content)).toEqual(['Write a hero defeating a villain']);
    expect(completeLlm).toHaveBeenCalledTimes(2);
  });

  it('does not silently rewrite duplicate identifiers in strict document imports', async () => {
    jest.mocked(completeLlm).mockResolvedValue(generated);

    const result = await resolveScriptTextForImport(generated);

    expect(result.fallback).toBe(true);
    expect(result.document.nodes.map(node => node.content)).toEqual(generated.split('\n'));
  });
});
