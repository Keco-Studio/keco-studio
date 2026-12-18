import type { SupabaseClient } from '@supabase/supabase-js';
import {
  LevelDesignServiceError,
  createLevelDesignService,
} from '@/features/level-design/services/levelDesignService';
import { createEmptyLevelDesignScene } from '@/features/level-design/model/scene';

const PAGE_ID = '57c5e319-5cc9-44de-ada1-cf11c514639c';
const DRAFT_ID = '1793c7a2-66a5-437f-b961-ed5201e78944';

function pageRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PAGE_ID,
    draft_id: DRAFT_ID,
    name: 'Level 1',
    position: 0,
    scene: createEmptyLevelDesignScene(),
    revision: 5,
    created_at: '2026-12-02T00:00:00.000Z',
    updated_at: '2026-12-02T00:00:01.000Z',
    ...overrides,
  };
}

describe('Level Design service', () => {
  it('saves a validated scene with the expected revision', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: pageRow(), error: null });
    const service = createLevelDesignService({ rpc } as unknown as SupabaseClient);
    const scene = createEmptyLevelDesignScene();

    await expect(service.savePage({ pageId: PAGE_ID, expectedRevision: 4, scene }))
      .resolves.toMatchObject({ id: PAGE_ID, draftId: DRAFT_ID, revision: 5, scene });
    expect(rpc).toHaveBeenCalledWith('save_level_design_page', {
      p_page_id: PAGE_ID,
      p_expected_revision: 4,
      p_scene: scene,
    });
  });

  it('maps stale saves to a stable conflict error', async () => {
    const rpc = jest.fn().mockResolvedValue({
      data: null,
      error: { code: '40001', message: 'LEVEL_DESIGN_CONFLICT' },
    });
    const service = createLevelDesignService({ rpc } as unknown as SupabaseClient);

    await expect(service.savePage({
      pageId: PAGE_ID,
      expectedRevision: 4,
      scene: createEmptyLevelDesignScene(),
    })).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects invalid scene payloads returned by the database', async () => {
    const rpc = jest.fn().mockResolvedValue({
      data: pageRow({ scene: { schemaVersion: 9 } }),
      error: null,
    });
    const service = createLevelDesignService({ rpc } as unknown as SupabaseClient);

    await expect(service.savePage({
      pageId: PAGE_ID,
      expectedRevision: 4,
      scene: createEmptyLevelDesignScene(),
    })).rejects.toEqual(expect.any(LevelDesignServiceError));
    await expect(service.savePage({
      pageId: PAGE_ID,
      expectedRevision: 4,
      scene: createEmptyLevelDesignScene(),
    })).rejects.toMatchObject({ code: 'INVALID_SCENE' });
  });

  it('maps last-page protection to an actionable error', async () => {
    const rpc = jest.fn().mockResolvedValue({
      data: null,
      error: { code: '23000', message: 'LEVEL_DESIGN_LAST_PAGE' },
    });
    const service = createLevelDesignService({ rpc } as unknown as SupabaseClient);

    await expect(service.deletePage(PAGE_ID)).rejects.toMatchObject({ code: 'LAST_PAGE' });
  });
});
