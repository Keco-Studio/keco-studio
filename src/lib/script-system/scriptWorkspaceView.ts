export type ScriptWorkspaceView = 'dialogue' | 'flow' | 'board';

export function parseScriptWorkspaceView(value: string | null): ScriptWorkspaceView {
  return value === 'flow' || value === 'board' ? value : 'dialogue';
}

export function scriptWorkspaceHref(input: {
  projectId: string;
  libraryId: string;
  view: ScriptWorkspaceView;
}): string {
  const base = `/script-system/${input.projectId}/script/${input.libraryId}`;
  return input.view === 'dialogue' ? base : `${base}?view=${input.view}`;
}
