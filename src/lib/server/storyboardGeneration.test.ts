jest.mock('server-only', () => ({}));

const completeLlm = jest.fn();
jest.mock('@/lib/agent/llm-client', () => ({
  completeLlm: (...args: unknown[]) => completeLlm(...args),
}));

import {
  generateStoryboardAction,
  generateStoryboardDirections,
} from './storyboardGeneration';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const STORYBOARD_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';

const content = {
  version: 1 as const,
  name: 'At the door',
  directorNotes: 'Push in slowly',
  dialogue: [],
  source: null,
  characters: [
    {
      id: 'visitor',
      name: 'Visitor',
      appearance: 'Blue coat',
      reference: { path: 'old/visitor.png', mimeType: 'image/png' as const },
    },
  ],
  shots: [
    {
      id: 'door',
      sourceRowId: null,
      scene: 'Hall',
      speaker: 'Visitor',
      dialogue: 'A letter for you.',
      durationSeconds: 3,
      cameraMovement: 'static' as const,
      effects: [],
      artwork: { path: 'old/door.png', mimeType: 'image/png' as const },
      branches: [],
    },
  ],
};

function setup() {
  const upload = jest.fn().mockResolvedValue({ data: { path: 'uploaded' }, error: null });
  const remove = jest.fn().mockResolvedValue({ data: null, error: null });
  const supabase = {
    storage: { from: jest.fn(() => ({ upload, remove })) },
  } as never;
  const getStoryboard = jest.fn().mockResolvedValue({
    id: STORYBOARD_ID,
    project_id: PROJECT_ID,
    revision: 2,
    content: structuredClone(content),
  });
  const saveStoryboard = jest.fn().mockImplementation(async (_supabase, input) => ({
    id: STORYBOARD_ID,
    project_id: PROJECT_ID,
    revision: 3,
    content: input.content,
  }));
  return {
    supabase,
    upload,
    remove,
    getStoryboard,
    saveStoryboard,
    generateDirections: jest.fn(),
    generateCharacterProfiles: jest.fn(),
    generateCharacterReference: jest.fn(),
    generateShotArtwork: jest.fn(),
    reserveProjectStorage: jest.fn().mockResolvedValue({
      reservationId: '44444444-4444-4444-8444-444444444444',
    }),
    finalizeProjectStorage: jest.fn().mockResolvedValue({}),
    releaseProjectStorage: jest.fn().mockResolvedValue({}),
    removeStoryboardAsset: jest.fn().mockResolvedValue(undefined),
  };
}

describe('Storyboard-owned generation', () => {
  beforeEach(() => completeLlm.mockReset());

  it('validates complete direction output from the model', async () => {
    completeLlm.mockResolvedValue(JSON.stringify({
      shots: [{
        id: 'door',
        cameraMovement: 'push-in',
        durationSeconds: 5,
        effects: ['fade-in', 'camera-shake'],
      }],
    }));

    await expect(generateStoryboardDirections(
      content,
      'Push in at the knock',
      new AbortController().signal,
    )).resolves.toEqual([{
      id: 'door',
      cameraMovement: 'push-in',
      durationSeconds: 5,
      effects: ['fade-in', 'camera-shake'],
    }]);
  });

  it('uploads generated shot artwork under the Storyboard and saves by revision', async () => {
    const dependencies = setup();
    dependencies.generateShotArtwork.mockResolvedValue({
      image: { bytes: Buffer.from('png'), mimeType: 'image/png', width: 192, height: 112 },
      visibleCharacterIds: ['visitor'],
    });

    const saved = await generateStoryboardAction({
      supabase: dependencies.supabase,
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      signal: new AbortController().signal,
    }, {
      action: 'shot-artwork',
      revision: 2,
      shotId: 'door',
      brief: 'Rainy evening',
    }, dependencies);

    expect(saved.revision).toBe(3);
    expect(dependencies.upload).toHaveBeenCalledWith(
      expect.stringContaining(`${PROJECT_ID}/storyboards/${STORYBOARD_ID}/shots/door/`),
      Buffer.from('png'),
      { contentType: 'image/png', upsert: false },
    );
    expect(dependencies.reserveProjectStorage).toHaveBeenCalledWith(
      dependencies.supabase,
      expect.objectContaining({
        projectId: PROJECT_ID,
        bucketId: 'project-assets',
        sourceKind: 'project_asset',
        sourceEntityId: STORYBOARD_ID,
      }),
    );
    expect(dependencies.finalizeProjectStorage).toHaveBeenCalledWith(
      dependencies.supabase,
      expect.objectContaining({
        reservationId: '44444444-4444-4444-8444-444444444444',
        actualBytes: 3,
        sourceEntityId: STORYBOARD_ID,
      }),
    );
    const savedContent = dependencies.saveStoryboard.mock.calls[0][1].content;
    expect(savedContent.shots[0]).toMatchObject({
      artwork: {
        path: expect.stringContaining(`${PROJECT_ID}/storyboards/${STORYBOARD_ID}/shots/door/`),
        mimeType: 'image/png',
        width: 192,
        height: 112,
      },
      visibleCharacterIds: ['visitor'],
    });
    expect(dependencies.saveStoryboard).toHaveBeenCalledWith(
      dependencies.supabase,
      expect.objectContaining({ storyboardId: STORYBOARD_ID, revision: 2 }),
    );
  });

  it('keeps the old artwork and file revision when generation fails', async () => {
    const dependencies = setup();
    dependencies.generateShotArtwork.mockRejectedValue(new Error('provider unavailable'));

    await expect(generateStoryboardAction({
      supabase: dependencies.supabase,
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      signal: new AbortController().signal,
    }, {
      action: 'shot-artwork',
      revision: 2,
      shotId: 'door',
      brief: '',
    }, dependencies)).rejects.toThrow('provider unavailable');

    expect(dependencies.upload).not.toHaveBeenCalled();
    expect(dependencies.saveStoryboard).not.toHaveBeenCalled();
    expect(content.shots[0].artwork).toEqual({ path: 'old/door.png', mimeType: 'image/png' });
  });

  it('keeps a committed replacement when old-file cleanup fails', async () => {
    const dependencies = setup();
    dependencies.generateShotArtwork.mockResolvedValue({
      image: { bytes: Buffer.from('png'), mimeType: 'image/png', width: 192, height: 112 },
      visibleCharacterIds: ['visitor'],
    });
    dependencies.removeStoryboardAsset.mockRejectedValue(new Error('settlement unavailable'));
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(generateStoryboardAction({
      supabase: dependencies.supabase,
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      signal: new AbortController().signal,
    }, {
      action: 'shot-artwork',
      revision: 2,
      shotId: 'door',
      brief: 'Rainy evening',
    }, dependencies)).rejects.toMatchObject({
      name: 'StoryboardGenerationCleanupError',
      storyboard: { revision: 3 },
    });

    expect(dependencies.removeStoryboardAsset).toHaveBeenCalledTimes(1);
    expect(dependencies.removeStoryboardAsset).toHaveBeenCalledWith(
      dependencies.supabase,
      expect.objectContaining({
        path: 'old/door.png',
        projectId: PROJECT_ID,
        storyboardId: STORYBOARD_ID,
        entity: { kind: 'shot', id: 'door' },
      }),
    );
    expect(consoleError).toHaveBeenCalledWith(
      '[storyboard-generation] committed cleanup failed',
      expect.any(Error),
    );
  });

  it('persists generated directions without changing dialogue or branch data', async () => {
    const dependencies = setup();
    dependencies.generateDirections.mockResolvedValue([
      { id: 'door', cameraMovement: 'push-in', durationSeconds: 6, effects: ['camera-shake'] },
    ]);

    await generateStoryboardAction({
      supabase: dependencies.supabase,
      actorUserId: USER_ID,
      storyboardId: STORYBOARD_ID,
      signal: new AbortController().signal,
    }, {
      action: 'directions',
      revision: 2,
      brief: 'Build tension',
    }, dependencies);

    expect(dependencies.saveStoryboard.mock.calls[0][1].content.shots[0]).toMatchObject({
      dialogue: 'A letter for you.',
      branches: [],
      cameraMovement: 'push-in',
      durationSeconds: 6,
      effects: ['camera-shake'],
    });
  });
});
