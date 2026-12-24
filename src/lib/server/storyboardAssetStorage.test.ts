jest.mock('server-only', () => ({}));

const getSupabaseServiceRoleClient = jest.fn();
jest.mock('@/lib/server/supabaseServiceRole', () => ({
  getSupabaseServiceRoleClient: () => getSupabaseServiceRoleClient(),
}));

import { removeStoryboardAsset } from './storyboardAssetStorage';

function client(options?: {
  removeError?: { message: string } | null;
  settlementError?: { message: string } | null;
}) {
  const remove = jest.fn().mockResolvedValue({
    data: null,
    error: options?.removeError ?? null,
  });
  const rpc = jest.fn().mockResolvedValue({
    data: { releasedBytes: 12, reused: false },
    error: options?.settlementError ?? null,
  });
  return {
    value: { storage: { from: jest.fn(() => ({ remove })) }, rpc } as never,
    remove,
    rpc,
  };
}

describe('removeStoryboardAsset', () => {
  beforeEach(() => jest.clearAllMocks());

  it('uses service-role storage and settles accounted bytes only after confirmed removal', async () => {
    const auth = client();
    const service = client();
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await removeStoryboardAsset(auth.value, 'other-owner/project/storyboards/board/old.png');

    expect(auth.remove).not.toHaveBeenCalled();
    expect(service.remove).toHaveBeenCalledWith([
      'other-owner/project/storyboards/board/old.png',
    ]);
    expect(service.rpc).toHaveBeenCalledWith(
      'service_settle_project_storage_file_deletion',
      {
        p_bucket_id: 'project-assets',
        p_object_path: 'other-owner/project/storyboards/board/old.png',
      },
    );
  });

  it('surfaces a returned storage removal error and does not settle bytes', async () => {
    const auth = client();
    const service = client({ removeError: { message: 'storage unavailable' } });
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await expect(removeStoryboardAsset(auth.value, 'owner/project/old.png'))
      .rejects.toThrow('storage unavailable');
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it('surfaces settlement errors after physical removal', async () => {
    const auth = client();
    const service = client({ settlementError: { message: 'settlement unavailable' } });
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await expect(removeStoryboardAsset(auth.value, 'owner/project/old.png'))
      .rejects.toThrow('settlement unavailable');
    expect(service.remove).toHaveBeenCalledTimes(1);
  });
});
