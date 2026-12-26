import type { StoryboardRow } from './storyboardService';
import { scriptWorkspaceHref } from '@/lib/script-system/scriptWorkspaceView';

export function legacyStoryboardDestination(
  storyboard: Pick<StoryboardRow, 'project_id' | 'source_script_library_id'>,
): string | null {
  if (!storyboard.source_script_library_id) return null;

  return scriptWorkspaceHref({
    projectId: storyboard.project_id,
    libraryId: storyboard.source_script_library_id,
    view: 'board',
  });
}
