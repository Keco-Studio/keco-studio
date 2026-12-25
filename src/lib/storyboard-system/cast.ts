import type { StoryboardContent } from './schema';

export function characterPortraitUrl(
  character: StoryboardContent['characters'][number],
  storyboardId?: string,
  revision = 0,
): string | undefined {
  if (character.reference && storyboardId) {
    return `/api/storyboards/${storyboardId}/export?characterId=${encodeURIComponent(character.id)}&revision=${revision}`;
  }
  if (character.scriptCharacterId) {
    return `/api/script-character-profiles/${encodeURIComponent(character.scriptCharacterId)}/portrait`;
  }
  return undefined;
}

export function missingCharacterReferenceCount(content: StoryboardContent) {
  return content.characters.filter((character) => !character.reference && !character.scriptCharacterId).length;
}

export function charactersAreReady(content: StoryboardContent) {
  return missingCharacterReferenceCount(content) === 0;
}
