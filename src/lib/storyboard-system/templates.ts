import { parseStoryboardContent, type StoryboardContent } from './schema';

export function createTemplateSnapshot(
  content: StoryboardContent,
  name: string,
): StoryboardContent {
  return parseStoryboardContent({
    ...content,
    name,
    source: null,
    characters: content.characters.map(({ reference: _reference, scriptCharacterId: _scriptCharacterId, ...character }) => character),
    shots: content.shots.map(({ artwork: _artwork, backdrop: _backdrop, ...shot }) => ({
      ...shot,
      sourceRowId: null,
    })),
  });
}
