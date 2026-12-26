import type { StoryboardContent, StoryboardShot } from './schema';

export const storyboardDirectionPrompt = `You are a storyboard director. Return one direction record for every supplied shot and keep each shot id unchanged. Choose camera movement, a positive integer duration in seconds, and ordered animation effects. Do not rewrite dialogue, speakers, scenes, or branches.`;

export const storyboardCharacterProfilePrompt = `Extract reusable visual character profiles from the supplied dialogue and existing profiles. Return JSON only. Keep original character names. Describe stable physical appearance and clothing; do not include temporary actions, expressions, or plot events.`;

export function storyboardCharacterProfileInput(
  content: StoryboardContent,
  brief: string,
) {
  return JSON.stringify({
    direction: brief,
    existingCharacters: content.characters.map(({ reference: _reference, ...character }) => character),
    dialogue: content.dialogue.map((line) => ({ speaker: line.speaker, text: line.text })),
  });
}

export function storyboardCharacterReferencePrompt(
  content: StoryboardContent,
  characterId: string,
) {
  const character = content.characters.find((item) => item.id === characterId);
  if (!character) throw new Error('Character not found');
  return `Single isolated transparent full-body pixel-art character reference, neutral standing pose, feet visible, no environment. Full color, clearly rendered facial features, distinct hair and clothing details, shaded pixel clusters. ${character.name}: ${character.appearance}`;
}

export function storyboardShotArtworkPrompt(
  content: StoryboardContent,
  shot: StoryboardShot,
  brief: string,
) {
  return [
    'Cinematic pixel-art storyboard frame, no captions or UI.',
    `Scene: ${shot.scene}.`,
    `Speaker: ${shot.speaker || 'Narrator'}.`,
    `Dialogue beat: ${shot.dialogue}.`,
    content.characters.length
      ? `Character designs: ${content.characters.map((item) => `${item.name}: ${item.appearance}`).join('; ')}.`
      : '',
    brief ? `Director notes: ${brief}.` : '',
  ].filter(Boolean).join(' ');
}
