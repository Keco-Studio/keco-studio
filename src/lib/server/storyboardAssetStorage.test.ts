jest.mock('server-only', () => ({}));

const getSupabaseServiceRoleClient = jest.fn();
jest.mock('@/lib/server/supabaseServiceRole', () => ({
  getSupabaseServiceRoleClient: () => getSupabaseServiceRoleClient(),
}));

import { removeStoryboardAsset } from './storyboardAssetStorage';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const STORYBOARD_ID = '22222222-2222-4222-8222-222222222222';
const OWNER_ID = '33333333-3333-4333-8333-333333333333';
const FILE_ID = '44444444-4444-4444-8444-444444444444';
const OBJECT_ID = '55555555-5555-4555-8555-555555555555';
const BACKDROP_PATH = `${OWNER_ID}/${PROJECT_ID}/storyboards/${STORYBOARD_ID}/shots/door/backdrops/${OBJECT_ID}.png`;
const ARTWORK_PATH = `${OWNER_ID}/${PROJECT_ID}/storyboards/${STORYBOARD_ID}/shots/door/${OBJECT_ID}.png`;

function query(
  result: { data: unknown; error: unknown } | (() => { data: unknown; error: unknown }),
  single = false,
) {
  const resolve = () => typeof result === 'function' ? result() : result;
  const value: Record<string, jest.Mock> & PromiseLike<unknown> = {
    select: jest.fn(),
    eq: jest.fn(),
    contains: jest.fn(),
    limit: jest.fn(),
    maybeSingle: jest.fn(),
    then: jest.fn((onfulfilled) => Promise.resolve(resolve()).then(onfulfilled)),
  };
  value.select.mockReturnValue(value);
  value.eq.mockReturnValue(value);
  value.contains.mockReturnValue(value);
  value.limit.mockReturnValue(value);
  value.maybeSingle.mockImplementation(async () => single ? resolve() : resolve());
  return value;
}

function client(options?: {
  path?: string;
  registry?: Record<string, unknown> | null;
  registryError?: { message: string } | null;
  reservation?: Record<string, unknown> | null;
  reservationError?: { message: string } | null;
  locations?: Record<string, unknown>[];
  locationsError?: { message: string } | null;
  storyboards?: Record<string, unknown>[];
  storyboardsError?: { message: string } | null;
  crossProjectReference?: boolean;
  storyboardReferenceSlot?: 'character' | 'artwork' | 'backdrop';
  removeError?: { message: string } | null;
  settlementError?: { message: string } | null;
}) {
  const path = options?.path ?? BACKDROP_PATH;
  const registry = options && 'registry' in options ? options.registry : {
    id: FILE_ID,
    project_id: PROJECT_ID,
    owner_id: OWNER_ID,
    bucket_id: 'project-assets',
    object_path: path,
    source_kind: 'project_asset',
    source_entity_id: STORYBOARD_ID,
    lifecycle_status: 'active',
  };
  const locations = options?.locations ?? [{
    file_id: FILE_ID,
    project_id: PROJECT_ID,
    owner_id: OWNER_ID,
    source_kind: 'project_asset',
    source_entity_id: STORYBOARD_ID,
  }];
  const remove = jest.fn().mockResolvedValue({
    data: null,
    error: options?.removeError ?? null,
  });
  const rpc = jest.fn().mockResolvedValue({
    data: { releasedBytes: 12, reused: false },
    error: options?.settlementError ?? null,
  });
  const from = jest.fn((table: string) => {
    if (table === 'project_storage_files') {
      return query({ data: registry, error: options?.registryError ?? null }, true);
    }
    if (table === 'project_storage_file_locations') {
      return query({ data: locations, error: options?.locationsError ?? null });
    }
    if (table === 'storage_upload_reservations') {
      return query({
        data: options?.reservation ?? null,
        error: options?.reservationError ?? null,
      }, true);
    }
    if (table === 'storyboards') {
      let projectScoped = false;
      let containedContent: unknown;
      const expectedContent = options?.storyboardReferenceSlot === 'character'
        ? { characters: [{ reference: { path } }] }
        : options?.storyboardReferenceSlot === 'artwork'
          ? { shots: [{ artwork: { path } }] }
          : { shots: [{ backdrop: { path } }] };
      const storyboardQuery = query(() => ({
        data: projectScoped && options?.crossProjectReference
          ? []
          : options?.storyboardReferenceSlot
            && JSON.stringify(containedContent) !== JSON.stringify(expectedContent)
            ? []
            : options?.storyboards ?? [],
        error: options?.storyboardsError ?? null,
      }));
      storyboardQuery.eq.mockImplementation((column: string) => {
        if (column === 'project_id') projectScoped = true;
        return storyboardQuery;
      });
      storyboardQuery.contains.mockImplementation((_column: string, value: unknown) => {
        containedContent = value;
        return storyboardQuery;
      });
      return storyboardQuery;
    }
    throw new Error(`Unexpected table ${table}`);
  });
  return {
    value: { storage: { from: jest.fn(() => ({ remove })) }, rpc, from } as never,
    remove,
    rpc,
    from,
  };
}

function removal(path = BACKDROP_PATH) {
  return {
    path,
    projectId: PROJECT_ID,
    storyboardId: STORYBOARD_ID,
    entity: { kind: 'shot' as const, id: 'door' },
  };
}

describe('removeStoryboardAsset', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([
    ['an uploaded backdrop', BACKDROP_PATH],
    ['generated shot artwork', ARTWORK_PATH],
  ])('deletes %s only after its namespace, registry, locations, and live references are verified', async (_label, path) => {
    const auth = client({ path });
    const service = client({ path });
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await removeStoryboardAsset(auth.value, removal(path) as never);

    expect(auth.remove).not.toHaveBeenCalled();
    expect(service.remove).toHaveBeenCalledWith([path]);
    expect(service.rpc).toHaveBeenCalledWith(
      'service_settle_project_storage_file_deletion',
      { p_bucket_id: 'project-assets', p_object_path: path },
    );
  });

  it.each([
    ['another project', `${OWNER_ID}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/storyboards/${STORYBOARD_ID}/shots/door/backdrops/${OBJECT_ID}.png`],
    ['another Storyboard', `${OWNER_ID}/${PROJECT_ID}/storyboards/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/shots/door/backdrops/${OBJECT_ID}.png`],
    ['another shot', `${OWNER_ID}/${PROJECT_ID}/storyboards/${STORYBOARD_ID}/shots/hall/backdrops/${OBJECT_ID}.png`],
  ])('refuses a path from %s before physical deletion', async (_label, path) => {
    const service = client({ path });
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await expect(removeStoryboardAsset(service.value, removal(path) as never))
      .rejects.toThrow('provenance');

    expect(service.remove).not.toHaveBeenCalled();
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it('refuses a registry entry with incompatible ownership metadata', async () => {
    const service = client({ registry: {
      id: FILE_ID,
      project_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      owner_id: OWNER_ID,
      bucket_id: 'project-assets',
      object_path: BACKDROP_PATH,
      source_kind: 'project_asset',
      source_entity_id: STORYBOARD_ID,
      lifecycle_status: 'active',
    } });
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await expect(removeStoryboardAsset(service.value, removal() as never))
      .rejects.toThrow('provenance');
    expect(service.remove).not.toHaveBeenCalled();
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it('allows rollback of a just-uploaded object proven by its pending reservation', async () => {
    const reservationId = '66666666-6666-4666-8666-666666666666';
    const service = client({
      registry: null,
      reservation: {
        id: reservationId,
        project_id: PROJECT_ID,
        requested_by: OWNER_ID,
        bucket_id: 'project-assets',
        object_path: BACKDROP_PATH,
        source_kind: 'project_asset',
        source_entity_id: STORYBOARD_ID,
        status: 'pending',
      },
    });
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await removeStoryboardAsset(service.value, {
      ...removal(),
      reservationId,
    } as never);

    expect(service.remove).toHaveBeenCalledWith([BACKDROP_PATH]);
    expect(service.rpc).toHaveBeenCalledTimes(1);
  });

  it('refuses a shared location instead of deleting a reused object', async () => {
    const service = client({ locations: [
      {
        file_id: FILE_ID, project_id: PROJECT_ID, owner_id: OWNER_ID,
        source_kind: 'project_asset', source_entity_id: STORYBOARD_ID,
      },
      {
        file_id: FILE_ID, project_id: PROJECT_ID, owner_id: OWNER_ID,
        source_kind: 'project_asset', source_entity_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
    ] });
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await expect(removeStoryboardAsset(service.value, removal() as never))
      .rejects.toThrow('provenance');
    expect(service.remove).not.toHaveBeenCalled();
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it('refuses deletion while any current Storyboard still references the path', async () => {
    const service = client({
      storyboardReferenceSlot: 'backdrop',
      storyboards: [{ id: STORYBOARD_ID }],
    });
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await expect(removeStoryboardAsset(service.value, removal() as never))
      .rejects.toThrow('still referenced');
    expect(service.remove).not.toHaveBeenCalled();
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it('refuses deletion when a Storyboard in another project references the exact path', async () => {
    const service = client({
      crossProjectReference: true,
      storyboardReferenceSlot: 'backdrop',
      storyboards: [{ id: '77777777-7777-4777-8777-777777777777' }],
    });
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await expect(removeStoryboardAsset(service.value, removal() as never))
      .rejects.toThrow('still referenced');

    const storyboardQueries = service.from.mock.results
      .filter((result) => result.type === 'return')
      .map((result) => result.value)
      .filter((value) => value.contains.mock.calls.length > 0);
    expect(storyboardQueries).toHaveLength(3);
    expect(storyboardQueries[2].contains).toHaveBeenCalledWith('content', {
      shots: [{ backdrop: { path: BACKDROP_PATH } }],
    });
    expect(storyboardQueries.every((queryValue) => (
      queryValue.limit.mock.calls.length === 1
      && queryValue.limit.mock.calls[0][0] === 1
    ))).toBe(true);
    expect(service.remove).not.toHaveBeenCalled();
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it('fails closed when an exact global reference query errors', async () => {
    const service = client({ storyboardsError: { message: 'global lookup unavailable' } });
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await expect(removeStoryboardAsset(service.value, removal() as never))
      .rejects.toThrow('global lookup unavailable');

    expect(service.remove).not.toHaveBeenCalled();
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['registry lookup', { registryError: { message: 'registry unavailable' } }],
    ['location lookup', { locationsError: { message: 'locations unavailable' } }],
    ['Storyboard reference lookup', { storyboardsError: { message: 'storyboards unavailable' } }],
  ])('fails closed on a %s error', async (_label, options) => {
    const service = client(options);
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await expect(removeStoryboardAsset(service.value, removal() as never)).rejects.toThrow();
    expect(service.remove).not.toHaveBeenCalled();
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it('surfaces a returned storage removal error and does not settle bytes', async () => {
    const service = client({ removeError: { message: 'storage unavailable' } });
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await expect(removeStoryboardAsset(service.value, removal() as never))
      .rejects.toThrow('storage unavailable');
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it('surfaces settlement errors after physical removal', async () => {
    const service = client({ settlementError: { message: 'settlement unavailable' } });
    getSupabaseServiceRoleClient.mockReturnValue(service.value);

    await expect(removeStoryboardAsset(service.value, removal() as never))
      .rejects.toThrow('settlement unavailable');
    expect(service.remove).toHaveBeenCalledTimes(1);
  });
});
