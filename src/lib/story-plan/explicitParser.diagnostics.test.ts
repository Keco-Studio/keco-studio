import { tryParseExplicitStory } from './explicitParser';
import { segmentStorySource } from './sourceSegments';

describe('explicit Script validation diagnostics', () => {
  it.each([
    ['missing content', 'Guide: Choose.\nO1: Go (jump O1)\nO1 branch [O1 | Go]', 'O1', /content/i],
    ['missing target', 'Guide: Choose.\nO1: Go (jump Missing)', 'Missing', /target|jump/i],
    ['duplicate choices', 'Guide: Choose.\nO1: Go (jump End)\nO1: Wait (jump End)\nEnd branch [End | End]\nGuide: Arrived.', 'O1', /duplicate/i],
    ['duplicate declarations', 'Guide: Start.\nEnd branch [End | End]\nGuide: Arrived.\nEnd branch [End | Again]\nGuide: Again.', 'End', /duplicate/i],
    ['mismatched declaration', 'Guide: Start.\nFirst branch [Other | End]\nGuide: Arrived.', 'First', /match/i],
  ])('identifies the offending label for %s without accepting invalid structure', (_name, text, label, reason) => {
    const diagnostics: string[] = [];

    const plan = tryParseExplicitStory(segmentStorySource(text, 'fixture'), message => diagnostics.push(message));

    expect(plan).toBeNull();
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toContain(label);
    expect(diagnostics[0]).toMatch(reason);
  });
});
