export type ScriptCreationTemplate = {
  id: string;
  name: string;
  description: string;
  sourceText: string;
};

export const MAX_SCRIPT_CREATION_SOURCE_SIZE = 10 * 1024 * 1024;
const utf8Encoder = new TextEncoder();

export const SCRIPT_CREATION_TEMPLATES = [
  {
    id: 'dialogue',
    name: 'Dialogue scene',
    description: 'Characters take turns — for story and NPCs',
    sourceText: [
      '**New dialogue scene**',
      'Location: ____ · Trigger: ____',
      'Character A: Opening line…',
      'Character B: Reply…',
      'Character A: Set up the next goal.',
    ].join('\n'),
  },
  {
    id: 'branching-quest',
    name: 'Branching quest',
    description: 'Player choices decide path and rewards',
    sourceText: [
      '**Branching quest**',
      'Quest goal: ____',
      'Quest giver: Could you do me a favor?',
      '▸ Accept → Quest starts, reward 100 coins',
      '▸ Decline → Affinity -1, can accept later',
      '**Ending**',
      'Completion conditions and rewards.',
    ].join('\n'),
  },
  {
    id: 'pre-battle',
    name: 'Pre-battle dialogue',
    description: 'Rival appears, taunts, battle starts',
    sourceText: [
      '**Pre-battle dialogue**',
      'Rival: So you’re the famous rookie?',
      'Hero: Battle me and find out!',
      '▸ Win → Earn a badge',
      '▸ Lose → Return to the recovery point',
    ].join('\n'),
  },
  {
    id: 'cutscene',
    name: 'Cutscene storyboard',
    description: 'One line per shot: camera, frame, dialogue',
    sourceText: [
      '**Cutscene storyboard**',
      'Shot 1 · Wide · Town at dawn, slow tilt down',
      'Shot 2 · Medium · Hero steps out the door',
      'Shot 3 · Close-up · The keepsake glints in hand',
    ].join('\n'),
  },
] as const satisfies readonly ScriptCreationTemplate[];

export type ScriptCreationTemplateId = typeof SCRIPT_CREATION_TEMPLATES[number]['id'];

export const SCRIPT_CREATION_TEMPLATE_IDS = SCRIPT_CREATION_TEMPLATES.map(
  (template) => template.id
) as unknown as readonly [ScriptCreationTemplateId, ...ScriptCreationTemplateId[]];

export function resolveScriptCreationTemplateSource(templateId: string): string {
  const template = SCRIPT_CREATION_TEMPLATES.find((candidate) => candidate.id === templateId);
  if (!template) {
    throw new Error(`Unknown Script template: ${templateId}`);
  }
  if (utf8Encoder.encode(template.sourceText).byteLength > MAX_SCRIPT_CREATION_SOURCE_SIZE) {
    throw new Error('Script template exceeds the 10 MB limit');
  }
  return template.sourceText;
}
