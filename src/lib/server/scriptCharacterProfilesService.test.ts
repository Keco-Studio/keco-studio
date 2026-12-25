import type { SupabaseClient } from '@supabase/supabase-js';
import { saveScriptCharacterProfile } from './scriptCharacterProfilesService';

describe('Script character profile updates', () => {
  it('updates a persisted character by identity when renamed, preserving its portrait', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const query = {
      select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), ilike: jest.fn().mockReturnThis(),
      maybeSingle: jest.fn().mockResolvedValue({ data: { id }, error: null }),
      update: jest.fn().mockReturnThis(), insert: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({ data: { id, name: 'New name', portrait_asset_id: 'portrait-1' }, error: null }),
    };
    const supabase = { from: jest.fn(() => query) } as unknown as SupabaseClient;
    const saved = await saveScriptCharacterProfile(supabase, {
      projectId: 'project', scriptLibraryId: 'script', actorUserId: 'actor',
      profile: { id, name: 'New name', appearance: 'Red coat' },
    });
    expect(query.eq).toHaveBeenCalledWith('id', id);
    expect(query.ilike).not.toHaveBeenCalled();
    expect(query.insert).not.toHaveBeenCalled();
    expect(query.update.mock.calls[0][0]).not.toHaveProperty('portrait_asset_id');
    expect(saved.portrait_asset_id).toBe('portrait-1');
  });
});
