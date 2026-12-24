jest.mock('server-only', () => ({}));

import {
  StoryboardShotBackdropUploadError,
  uploadStoryboardShotBackdrop,
} from './storyboardShotBackdropUpload';
import { StoryboardConflictError } from '@/lib/storyboard-system/storyboardService';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const STORYBOARD_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const RESERVATION_ID = '44444444-4444-4444-8444-444444444444';

const content = {
  version: 1 as const,
  name: 'At the door',
  directorNotes: '',
  dialogue: [],
  source: null,
  characters: [],
  shots: [{
    id: 'door', sourceRowId: null, scene: 'Door', speaker: '', dialogue: '',
    durationSeconds: 3, cameraMovement: 'static' as const, effects: [], branches: [],
    artwork: { path: 'old/artwork.png', mimeType: 'image/png' as const },
    backdrop: { path: 'old/backdrop.png', mimeType: 'image/png' as const },
  }],
};

function setup() {
  const upload = jest.fn().mockResolvedValue({ data: { path: 'uploaded' }, error: null });
  const supabase = { storage: { from: jest.fn(() => ({ upload })) } } as never;
  const getStoryboard = jest.fn().mockResolvedValue({
    id: STORYBOARD_ID, project_id: PROJECT_ID, revision: 2, content: structuredClone(content),
  });
  const saveStoryboard = jest.fn().mockImplementation(async (_client, input) => ({
    id: STORYBOARD_ID, project_id: PROJECT_ID, revision: 3, content: input.content,
  }));
  return {
    supabase,
    upload,
    getStoryboard,
    saveStoryboard,
    getUserProjectRole: jest.fn().mockResolvedValue({ role: 'editor', isOwner: false }),
    inspectProjectGameAssetBytes: jest.fn().mockResolvedValue({
      sha256: 'a'.repeat(64), width: 1920, height: 1080, hasTransparency: false,
    }),
    reserveProjectStorage: jest.fn().mockResolvedValue({ reservationId: RESERVATION_ID }),
    finalizeProjectStorage: jest.fn().mockResolvedValue({}),
    releaseProjectStorage: jest.fn().mockResolvedValue({}),
    removeStoryboardAsset: jest.fn().mockResolvedValue(undefined),
  };
}

function imageFile() {
  return new File([Uint8Array.from([137, 80, 78, 71])], 'door.png', { type: 'image/png' });
}

async function uploadWith(dependencies: ReturnType<typeof setup>) {
  return uploadStoryboardShotBackdrop({
    supabase: dependencies.supabase,
    actorUserId: USER_ID,
    storyboardId: STORYBOARD_ID,
    shotId: 'door',
    revision: 2,
    file: imageFile(),
  }, dependencies);
}

describe('uploadStoryboardShotBackdrop', () => {
  it('requires editor access before reserving storage', async () => {
    const dependencies = setup();
    dependencies.getUserProjectRole.mockResolvedValue({ role: 'viewer', isOwner: false });

    await expect(uploadWith(dependencies)).rejects.toMatchObject({
      name: 'StoryboardPermissionError',
    });
    expect(dependencies.reserveProjectStorage).not.toHaveBeenCalled();
    expect(dependencies.saveStoryboard).not.toHaveBeenCalled();
  });

  it('stores inspected bytes and CAS-saves a server-authored backdrop reference', async () => {
    const dependencies = setup();

    const saved = await uploadWith(dependencies);

    expect(saved.revision).toBe(3);
    expect(dependencies.upload).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`^${USER_ID}/${PROJECT_ID}/storyboards/${STORYBOARD_ID}/shots/door/backdrops/.+\\.png$`)),
      Buffer.from([137, 80, 78, 71]),
      { contentType: 'image/png', upsert: false },
    );
    expect(dependencies.reserveProjectStorage).toHaveBeenCalledWith(
      dependencies.supabase,
      expect.objectContaining({
        projectId: PROJECT_ID,
        bucketId: 'project-assets',
        expectedBytes: 4,
        mimeType: 'image/png',
        sourceEntityId: STORYBOARD_ID,
      }),
    );
    const savedShot = dependencies.saveStoryboard.mock.calls[0][1].content.shots[0];
    expect(savedShot.backdrop).toEqual({
      path: expect.any(String), mimeType: 'image/png', width: 1920, height: 1080,
    });
    expect(savedShot.artwork).toBeUndefined();
    expect(savedShot.backdrop).not.toHaveProperty('bytes');
    expect(dependencies.removeStoryboardAsset).toHaveBeenCalledWith(
      dependencies.supabase, expect.objectContaining({
        path: 'old/backdrop.png',
        projectId: PROJECT_ID,
        storyboardId: STORYBOARD_ID,
        entity: { kind: 'shot', id: 'door' },
      }),
    );
    expect(dependencies.removeStoryboardAsset).toHaveBeenCalledWith(
      dependencies.supabase, expect.objectContaining({
        path: 'old/artwork.png',
        entity: { kind: 'shot', id: 'door' },
      }),
    );
  });

  it('rolls back the new object and leaves previous media on a CAS conflict', async () => {
    const dependencies = setup();
    dependencies.saveStoryboard.mockRejectedValue(new StoryboardConflictError());

    await expect(uploadWith(dependencies)).rejects.toBeInstanceOf(StoryboardConflictError);

    const uploadedPath = dependencies.upload.mock.calls[0][0];
    expect(dependencies.removeStoryboardAsset).toHaveBeenCalledWith(
      dependencies.supabase, expect.objectContaining({ path: uploadedPath }),
    );
    expect(dependencies.removeStoryboardAsset).not.toHaveBeenCalledWith(
      dependencies.supabase, expect.objectContaining({ path: 'old/backdrop.png' }),
    );
  });

  it('maps invalid inspected bytes to a stable upload error', async () => {
    const dependencies = setup();
    dependencies.inspectProjectGameAssetBytes.mockRejectedValue(new Error('invalid image'));

    await expect(uploadWith(dependencies)).rejects.toBeInstanceOf(
      StoryboardShotBackdropUploadError,
    );
    expect(dependencies.reserveProjectStorage).not.toHaveBeenCalled();
  });
});
