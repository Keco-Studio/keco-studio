/** Convert to the existing Script text syntax; JSON is only an internal projection. */
import { parseStoryDocument } from '@/lib/story-ir/schema';
import { sourceRefForUnit } from '@/lib/story-ir/sourceUnits';
import { completeLlm } from '@/lib/agent/llm-client';
import type { ChatMessage } from '@/lib/agent/types';
import { buildStoryExtractionFromPlan } from '@/lib/story-extraction/fromPlan';
import { materializeStoryExtraction } from '@/lib/story-extraction/materializer';
import { buildDeterministicStoryPlotPlan } from '@/lib/story-plot/deterministicBuilder';
import { segmentStorySource, type SegmentedStorySource } from '@/lib/story-plan/sourceSegments';
import { tryParseExplicitStory, tryBuildLinearStoryFallback } from '@/lib/story-plan/explicitParser';
import { buildStoryAuditProjection } from '@/lib/story-plan/projection';
import type { ResolveStoryPlanOptions, ResolvedAuditedStory } from '@/lib/story-plan/conversion';
import type { StoryRelationshipPlan } from '@/lib/story-plan/schema';
import {
  SCRIPT_TEXT_CONVERSION_RULES,
  SCRIPT_TEXT_CREATION_RULES,
} from './scriptTextGrammar';
import { readScriptCharacterProfiles } from '@/lib/script-system/scriptCharacterProfiles';
import { naturalScriptSource, naturalChoiceLabels } from './naturalScriptSource';

export type ResolvedScriptText = ResolvedAuditedStory & {
  scriptText?: string;
  originalSourceText: string;
  fallback: boolean;
  validationError?: string;
};

export type ResolveScriptTextOptions = ResolveStoryPlanOptions & {
  creativeExpansion?: boolean;
  trustedScriptSyntax?: boolean;
};

function clean(raw: string): string {
  return raw.trim().replace(/^```[^\n]*\n/, '').replace(/\n```$/, '').trim();
}
const comparable = (text: string) => text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

class ScriptTextValidationError extends Error {}

function normalizeGeneratedScriptSyntax(text: string): string {
  return text
    .replace(/^([\t ]*)Title[：:][\t ]*(\*\*[^*\r\n]+\*\*)[\t ]*$/gim, '$1$2')
    .replace(/^([\t ]*)(?:Branch|Merge)[：:][\t ]*([A-Za-z][A-Za-z0-9_-]{0,63}[\t ]+(?:branch|merge)[\t ]*[【[][^\r\n]*[】\]])[\t ]*$/gim, '$1$2');
}

function normalizeGeneratedChoiceIds(text: string): string {
  const source = segmentStorySource(text, 'generated-choice-ids');
  const choiceUnits = new Set(source.segments.filter(segment => segment.kind === 'choice_text').map(segment => segment.unitId));
  const choices = source.units.flatMap(unit => {
    const match = choiceUnits.has(unit.id) && /^([A-Za-z][A-Za-z0-9_-]{0,63})\s*[：:]/.exec(unit.text);
    return match ? [{ identifier: match[1], start: unit.start }] : [];
  });
  const reserved = new Set(choices.map(choice => choice.identifier));
  const seen = new Set<string>();
  let normalized = '';
  let offset = 0;
  for (const choice of choices) {
    if (!seen.has(choice.identifier)) {
      seen.add(choice.identifier);
      continue;
    }
    let index = 2;
    let identifier: string;
    do {
      const suffix = `_${index++}`;
      identifier = `${choice.identifier.slice(0, 64 - suffix.length)}${suffix}`;
    } while (reserved.has(identifier));
    reserved.add(identifier);
    normalized += text.slice(offset, choice.start) + identifier;
    offset = choice.start + choice.identifier.length;
  }
  return normalized + text.slice(offset);
}

function compile(text: string, options: ResolveStoryPlanOptions, fallback = false): ResolvedScriptText {
  if (!fallback) {
    const parsed = segmentStorySource(text, 'format');
    text = parsed.units.map(unit => {
      const parts = parsed.segments.filter(s => s.unitId === unit.id);
      const speaker = parts.find(s => s.kind === 'speaker');
      const dialogue = parts.find(s => s.kind === 'dialogue');
      if (speaker && dialogue && !parts.some(s => s.kind === 'stage_direction' || s.kind === 'command')) {
        return `${speaker.text}: ${dialogue.text}`;
      }
      if (parts.length === 1 && parts[0].kind === 'scene_heading') return `**${parts[0].text}**`;
      if (parts.length === 1 && parts[0].kind === 'narration') return `*${parts[0].text}*`;
      return unit.text;
    }).join('\n');
  }
  const source = segmentStorySource(text, options.sourceId ?? 'script-text');
  // A failed import is readable content, never executable instructions.
  if (fallback) {
    source.commands = [];
    source.segments = source.units.map((unit, index) => ({
      id: `fallback-${index}`, unitId: unit.id, kind: 'narration' as const,
      text: unit.text, start: unit.start, end: unit.end, display: true, required: true,
    }));
  }
  const structured = source.segments.some(s => ['branch_marker', 'jump_hint', 'choice_text'].includes(s.kind));
  let structureError: string | undefined;
  const plan: StoryRelationshipPlan | null = fallback
    ? tryBuildLinearStoryFallback(source)
    : tryParseExplicitStory(source, message => { structureError = message; })
      ?? (!structured ? tryBuildLinearStoryFallback(source) : null);
  if (!plan) throw new ScriptTextValidationError(structureError ?? 'Script branches or jumps could not be parsed.');
  const extraction = buildStoryExtractionFromPlan(plan, source);
  const document = fallback ? parseStoryDocument({
    version: 1, entryLabel: 'Node1',
    nodes: source.units.map((unit, index) => ({
      label: `Node${index + 1}`, type: 'narration', content: unit.text,
      ...(index + 1 < source.units.length ? { next: `Node${index + 2}` } : {}),
      commands: [], options: [], sourceRefs: [sourceRefForUnit(unit)],
    })),
  }) : materializeStoryExtraction(extraction, source, options.roleMap, { enforceVisibleTextContract: true });
  const projection = buildStoryAuditProjection(document);
  const plotPlan = buildDeterministicStoryPlotPlan(document);
  return {
    document, plotPlan, source, extraction, projection,
    audit: { verdict: 'pass', issues: [] }, approval: 'validation_pass', auditSkipped: true,
    converted: false, attempts: 0, scriptText: fallback ? undefined : text, originalSourceText: text, fallback,
  };
}

function checkCoverage(original: SegmentedStorySource, candidate: ResolvedScriptText): void {
  const originalProfiles = readScriptCharacterProfiles(original.content);
  const candidateProfiles = readScriptCharacterProfiles(candidate.scriptText ?? '');
  if (originalProfiles.length !== candidateProfiles.length || originalProfiles.some((profile, index) =>
    comparable(profile.name) !== comparable(candidateProfiles[index].name)
    || comparable(profile.description) !== comparable(candidateProfiles[index].description))) {
    throw new Error('Preserve explicit Character names and descriptions without inventing profiles.');
  }
  let output = comparable([
    ...candidate.source.segments.filter(segment => segment.display).map(segment => segment.text),
    ...candidate.document.nodes.flatMap(node => [node.content, ...node.options.map(option => option.text)]),
  ].join('\n'));
  // Compare player-visible source segments, not formatting markers or headings invented by the parser.
  for (const segment of original.segments.filter(s => s.display && s.kind !== 'speaker')) {
    const unit = original.units.find(u => u.id === segment.unitId);
    const choiceLabels = naturalChoiceLabels(unit?.text ?? '');
    if (choiceLabels.length) {
      const options = candidate.document.nodes.flatMap(n => n.options.map(o => comparable(o.text)));
      if (!choiceLabels.every(label => options.includes(comparable(label)))) throw new Error('Preserve all declared choice labels.');
      continue;
    }
    const content = comparable(segment.text);
    // A source routing heading can become a branch declaration. It is not spoken
    // dialogue, and must survive verbatim in that branch's description.
    const isChoiceCondition = /^(?:(?:\u5982\u679c|\u82e5|\u5f53).*(?:\u9009\u62e9|\u9009\u4e2d)|if\s+(?:the\s+)?player\s+chooses?\b).*[：:]\s*$/i.test(segment.text);
    if (segment.kind === 'narration' && isChoiceCondition
      && candidate.source.segments.some(s => s.kind === 'branch_marker' && comparable(s.text) === content)) continue;
    if (content && !output.includes(content)) throw new Error(`Preserve source text: ${segment.text.slice(0, 160)}`);
    if (content) output = output.replace(content, '');
  }
  if (candidate.document.nodes.some(n => n.options.length) && !/choose|choice|option|branch|either|\u9009\u62e9|\u9009\u9879|\u5206\u652f/i.test(original.content)) {
    throw new Error('Do not invent choices for a linear source.');
  }
  const expectedChoices = sourceChoiceTexts(original).map(comparable);
  const remainingChoices = candidate.document.nodes
    .flatMap(node => node.options.map(option => comparable(option.text)));
  for (const expectedChoice of expectedChoices) {
    const index = remainingChoices.indexOf(expectedChoice);
    if (index < 0) throw new Error('Preserve every source branch as a playable choice.');
    remainingChoices.splice(index, 1);
  }
  if (remainingChoices.length > 0) throw new Error('Do not invent choices beyond the source branches.');
  const commands = (source: SegmentedStorySource) => source.commands.map(c => `${c.variable}${c.operator}${c.value}`).sort().join('|');
  if (commands(original) !== commands(candidate.source)) throw new Error('Preserve the original variable effects exactly.');
  const remainingDialogue = candidate.source.units.flatMap(unit => {
    const segments = candidate.source.segments.filter(segment => segment.unitId === unit.id);
    const speaker = segments.find(segment => segment.kind === 'speaker');
    const dialogue = segments.find(segment => segment.kind === 'dialogue');
    return speaker && dialogue
      ? [{ speaker: comparable(speaker.text), content: comparable(dialogue.text) }]
      : [];
  });
  for (const unit of original.units) {
    if (naturalChoiceLabels(unit.text).length) continue;
    const segments = original.segments.filter(s => s.unitId === unit.id);
    const speaker = comparable(segments.find(s => s.kind === 'speaker')?.text ?? '');
    const dialogue = segments.find(s => s.kind === 'dialogue');
    if (!speaker || !dialogue) continue;
    const index = remainingDialogue.findIndex(n => n.speaker === speaker && n.content === comparable(dialogue.text));
    if (index < 0) throw new Error('Preserve dialogue ownership and repeated lines.');
    remainingDialogue.splice(index, 1);
  }
  if (remainingDialogue.length && original.segments.some(s => s.kind === 'dialogue')) {
    throw new Error('Do not add dialogue or repeat source lines.');
  }
  const sourceText = comparable(original.content);
  for (const node of candidate.document.nodes) {
    if (node.speaker && !sourceText.includes(comparable(node.speaker))) throw new Error('Do not invent speakers.');
  }
  const candidateVisibleText = [
    ...candidate.source.segments.filter(segment => segment.display).map(segment => segment.text),
    ...candidate.document.nodes.flatMap(node => node.options.map(option => option.text)),
  ];
  for (const text of candidateVisibleText) {
    const content = comparable(text);
    if (content && !sourceText.includes(content)) throw new Error(`Do not add or rewrite story text: ${text.slice(0, 160)}`);
  }
}

function sourceChoiceTexts(source: SegmentedStorySource): string[] {
  const segmented = source.segments
    .filter(segment => segment.kind === 'choice_text')
    .map(segment => segment.text);
  if (segmented.length > 0) return segmented;

  const declared = source.units.flatMap(unit => naturalChoiceLabels(unit.text));
  if (declared.length > 0) return declared;

  return source.units.flatMap(unit => {
    const chinese = /^(?:\u5982\u679c|\u82e5|\u5f53).*?(?:\u9009\u62e9|\u9009\u4e2d)(.+?)[\uff1a:]\s*$/.exec(unit.text.trim());
    if (chinese?.[1]?.trim()) return [chinese[1].trim()];
    const english = /^if\s+(?:the\s+)?player\s+chooses?\s+(.+?)[：:]\s*$/i.exec(unit.text.trim());
    return english?.[1]?.trim() ? [english[1].trim()] : [];
  });
}

export async function resolveScriptTextForImport(
  sourceText: string,
  options: ResolveScriptTextOptions = {},
): Promise<ResolvedScriptText> {
  options.signal?.throwIfAborted();
  if (!sourceText.trim()) throw new Error('Document contains no readable text.');
  if (sourceText.length > (options.maxSourceChars ?? 60_000)) throw new Error('Document exceeds the conversion size limit.');
  const normalizedSource = naturalScriptSource(sourceText);
  const original = segmentStorySource(normalizedSource, options.sourceId ?? 'script-text');
  if (options.trustedScriptSyntax) {
    const result = compile(sourceText, options);
    return { ...result, originalSourceText: sourceText, converted: result.scriptText !== sourceText };
  }
  const explicitLinearSyntax = !options.creativeExpansion && original.units.every(unit => {
    if (/^\*\*[^*\r\n]+\*\*$/.test(unit.text) || /^\*[^*\r\n]+\*$/.test(unit.text)) return true;
    const segments = original.segments.filter(segment => segment.unitId === unit.id);
    return segments.some(segment => segment.kind === 'speaker')
      && segments.some(segment => segment.kind === 'dialogue')
      && !segments.some(segment => ['choice_text', 'branch_marker', 'jump_hint'].includes(segment.kind))
      && naturalChoiceLabels(unit.text).length === 0;
  });
  if (explicitLinearSyntax) {
    try {
      const result = compile(sourceText, options);
      return { ...result, originalSourceText: sourceText, converted: result.scriptText !== sourceText };
    } catch {}
  }
  if (tryParseExplicitStory(original)) {
    try {
      const result = compile(sourceText, options);
      return { ...result, originalSourceText: sourceText, converted: result.scriptText !== sourceText };
    } catch { /* Repair invalid targets below. */ }
  }
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: options.creativeExpansion
        ? SCRIPT_TEXT_CREATION_RULES
        : SCRIPT_TEXT_CONVERSION_RULES,
    },
    { role: 'user', content: normalizedSource },
  ];
  let validationError: string | undefined;
  for (let attempt = 1; attempt <= 2; attempt++) {
    options.signal?.throwIfAborted();
    options.onProgress?.({ phase: 'conversion', attempt, message: 'Converting document to Script' });
    const timeout = AbortSignal.timeout(options.llmTimeoutMs ?? 90_000);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    let text = '';
    try {
      text = clean(await completeLlm(messages, {
        signal, usageBinding: options.usageBinding, temperature: 0, maxTokens: 16000, thinking: 'disabled',
      }));
      options.signal?.throwIfAborted();
      if (!text || /^[{[]/.test(text)) throw new Error('Return Script text, not JSON.');
      if (options.creativeExpansion) text = normalizeGeneratedChoiceIds(normalizeGeneratedScriptSyntax(text));
      const candidate = compile(text, options);
      if (!options.creativeExpansion) checkCoverage(original, candidate);
      return { ...candidate, originalSourceText: sourceText, converted: text !== sourceText, attempts: attempt };
    } catch (error) {
      options.signal?.throwIfAborted();
      validationError = error instanceof ScriptTextValidationError ? error.message : undefined;
      options.onProgress?.({ phase: 'deterministic_validation', attempt,
        message: `Script validation failed: ${error instanceof Error ? error.message : 'Invalid Script'}` });
      if (!text) break; // Provider unavailable: keep content instead of waiting for another provider failure.
      messages.push({ role: 'assistant', content: text });
      messages.push({ role: 'user', content: `Repair the Script and return the complete text. ${error instanceof Error ? error.message : 'Invalid Script'}` });
    }
  }
  options.signal?.throwIfAborted();
  options.onProgress?.({ phase: 'deterministic_validation', message: 'Preserving document content for visual editing' });
  const result = compile(sourceText, options, true);
  return { ...result, converted: true, attempts: 2, ...(validationError ? { validationError } : {}) };
}
