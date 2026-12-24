import {
  parseScriptWorkspaceView,
  scriptWorkspaceHref,
} from './scriptWorkspaceView';

describe('script workspace view routing', () => {
  it.each([
    [null, 'dialogue'],
    ['flow', 'flow'],
    ['board', 'board'],
    ['unknown', 'dialogue'],
  ] as const)('parses %p as %s', (value, expected) => {
    expect(parseScriptWorkspaceView(value)).toBe(expected);
  });

  it('builds canonical workspace URLs', () => {
    expect(scriptWorkspaceHref({
      projectId: 'p',
      libraryId: 'l',
      view: 'dialogue',
    })).toBe('/script-system/p/script/l');
    expect(scriptWorkspaceHref({
      projectId: 'p',
      libraryId: 'l',
      view: 'board',
    })).toBe('/script-system/p/script/l?view=board');
  });
});
