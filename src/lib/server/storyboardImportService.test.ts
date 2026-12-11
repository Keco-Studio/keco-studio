const readScriptFlow = jest.fn();
const getStoryboard = jest.fn();
const saveStoryboard = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('./scriptFlowEditingService', () => ({
  readScriptFlow: (...args: unknown[]) => readScriptFlow(...args),
}));
jest.mock('@/lib/storyboard-system/storyboardService', () => ({
  getStoryboard: (...args: unknown[]) => getStoryboard(...args),
  saveStoryboard: (...args: unknown[]) => saveStoryboard(...args),
}));

import {
  applyStoryboardImport,
  previewStoryboardImport,
  StoryboardImportChangedError,
} from './storyboardImportService';

const STORYBOARD_ID = '22222222-2222-4222-8222-222222222222';
const PROJECT_ID = '33333333-3333-4333-8333-333333333333';
const SCRIPT_ID = '44444444-4444-4444-8444-444444444444';
const USER_ID = '55555555-5555-4555-8555-555555555555';
const supabase = { client: 'supabase' } as never;

const currentContent = {
  version: 1 as const,
  name: 'Door scene',
  directorNotes: '',
  dialogue: [],
  characters: [],
  source: null,
  shots: [
    {
      id: 'kept-shot',
      sourceRowId: 'a',
      scene: 'Custom scene',
      speaker: 'Narrator',
      dialogue: 'Old line',
      durationSeconds: 8,
      cameraMovement: 'static' as const,
      effects: ['fade-in' as const],
      artwork: { path: 'storyboards/old.png', mimeType: 'image/png' as const },
      branches: [],
    },
    {
      id: 'removed-shot',
      sourceRowId: 'removed',
      scene: 'Removed',
      speaker: '',
      dialogue: '',
      durationSeconds: 3,
      cameraMovement: 'push-in' as const,
      effects: [],
      branches: [],
    },
  ],
};

const storyboard = {
  id: STORYBOARD_ID,
  project_id: PROJECT_ID,
  revision: 7,
  content: currentContent,
};

describe('Storyboard import service', () => {
  beforeEach(() => {
    getStoryboard.mockReset().mockResolvedValue(storyboard);
    saveStoryboard.mockReset().mockImplementation(
      async (_client, input) => ({ ...storyboard, revision: 8, content: input.content }),
    );
    readScriptFlow.mockReset().mockResolvedValue({
      fingerprint: 'persisted-script-v2',
      rows: [
        { id: 'a', values: { Label: 'A', Name: 'Narrator', Content: 'New line' } },
        { id: 'b', values: { Label: 'B', Name: 'Visitor', Content: 'Hello', Commands: 'End' } },
      ],
    });
  });

  it('previews persisted Script changes without writing the Storyboard', async () => {
    const preview = await previewStoryboardImport({
      supabase,
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      scriptLibraryId: SCRIPT_ID,
    });

    expect(preview).toEqual({
      diff: { added: 1, removed: 1, invalidated: 1 },
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      sourceChanged: true,
    });
    expect(saveStoryboard).not.toHaveBeenCalled();
    expect(readScriptFlow).toHaveBeenCalledWith({
      supabase,
      actorUserId: USER_ID,
      projectId: PROJECT_ID,
      libraryId: SCRIPT_ID,
    });
  });

  it('recomputes a confirmed preview and saves one reconciled candidate', async () => {
    const preview = await previewStoryboardImport({
      supabase,
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      scriptLibraryId: SCRIPT_ID,
    });
    const saved = await applyStoryboardImport({
      supabase,
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      scriptLibraryId: SCRIPT_ID,
      expectedRevision: 7,
      expectedFingerprint: preview.fingerprint,
    });

    expect(saved.revision).toBe(8);
    expect(saveStoryboard).toHaveBeenCalledTimes(1);
    expect(saveStoryboard.mock.calls[0][1]).toMatchObject({
      storyboardId: STORYBOARD_ID,
      revision: 7,
      content: {
        source: { libraryId: SCRIPT_ID, fingerprint: 'persisted-script-v2' },
        shots: [
          {
            id: 'kept-shot',
            sourceRowId: 'a',
            dialogue: 'New line',
            durationSeconds: 8,
            artwork: { path: 'storyboards/old.png', mimeType: 'image/png' },
          },
          expect.objectContaining({ sourceRowId: 'b' }),
        ],
      },
    });
  });

  it('rejects apply when the Storyboard revision no longer matches the preview', async () => {
    await expect(applyStoryboardImport({
      supabase,
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      scriptLibraryId: SCRIPT_ID,
      expectedRevision: 6,
      expectedFingerprint: 'old-preview',
    })).rejects.toBeInstanceOf(StoryboardImportChangedError);
    expect(saveStoryboard).not.toHaveBeenCalled();
  });
});
