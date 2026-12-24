import { describe, expect, it } from '@jest/globals';
import { legacyStoryboardDestination } from './legacyStoryboardDestination';

const storyboard = {
  id: 'storyboard-id',
  project_id: 'project-id',
  source_script_library_id: 'library-id',
};

describe('legacyStoryboardDestination', () => {
  it('opens a legacy Storyboard in its source Script board workspace', () => {
    expect(legacyStoryboardDestination(storyboard)).toBe(
      '/script-system/project-id/script/library-id?view=board',
    );
  });

  it('does not guess a Script workspace without a source library', () => {
    expect(legacyStoryboardDestination({
      ...storyboard,
      source_script_library_id: null,
    })).toBeNull();
  });
});
