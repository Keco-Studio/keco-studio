import type { StoryboardContent } from './schema';

export function missingCharacterReferenceCount(content: StoryboardContent) {
  return content.characters.filter((character) => !character.reference).length;
}

export function charactersAreReady(content: StoryboardContent) {
  return missingCharacterReferenceCount(content) === 0;
}
