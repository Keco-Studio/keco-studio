import { NextRequest } from 'next/server';

const getUserProjectRole = jest.fn();
const listScriptCharacterProfiles = jest.fn();
const saveScriptCharacterProfile = jest.fn();
let authenticatedUser: { id: string } | null = { id: '33333333-3333-4333-8333-333333333333' };
const mockSupabase = { client: 'supabase' };

const withAuth = jest.fn((handler: Function, options: { unauthorizedResponse?: () => Response } = {}) => (
  async (request: NextRequest, context?: unknown) => {
    if (!authenticatedUser) return options.unauthorizedResponse?.() ?? new Response(null, { status: 401 });
    return handler(request, context, { supabase: mockSupabase, user: authenticatedUser });
  }
));

jest.mock('@/lib/auth/route-auth', () => ({
  withAuth: (...args: unknown[]) => withAuth(...args),
}));
jest.mock('@/lib/services/authorizationService', () => ({
  AuthorizationError: class AuthorizationError extends Error {},
  getUserProjectRole: (...args: unknown[]) => getUserProjectRole(...args),
}));
jest.mock('@/lib/server/scriptCharacterProfilesService', () => ({
  listScriptCharacterProfiles: (...args: unknown[]) => listScriptCharacterProfiles(...args),
  saveScriptCharacterProfile: (...args: unknown[]) => saveScriptCharacterProfile(...args),
  ScriptCharacterProfileConflictError: class ScriptCharacterProfileConflictError extends Error {},
  ScriptCharacterProfileSourceError: class ScriptCharacterProfileSourceError extends Error {},
}));

import { GET, POST } from '@/app/api/script-character-profiles/route';
import {
  ScriptCharacterProfileConflictError,
  ScriptCharacterProfileSourceError,
} from '@/lib/server/scriptCharacterProfilesService';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const LIBRARY_ID = '22222222-2222-4222-8222-222222222222';

describe('Script character profiles route', () => {
  beforeEach(() => {
    authenticatedUser = { id: '33333333-3333-4333-8333-333333333333' };
    getUserProjectRole.mockReset().mockResolvedValue({ role: 'editor' });
    listScriptCharacterProfiles.mockReset().mockResolvedValue({ characters: [], libraryTables: [] });
    saveScriptCharacterProfile.mockReset().mockResolvedValue({ id: '44444444-4444-4444-8444-444444444444', name: 'Sol' });
  });

  it('lists project-scoped profiles and Library character choices', async () => {
    const response = await GET(new NextRequest(
      `https://example.test/api/script-character-profiles?projectId=${PROJECT_ID}&scriptLibraryId=${LIBRARY_ID}`,
    ), undefined as never);

    expect(response.status).toBe(200);
    expect(getUserProjectRole).toHaveBeenCalledWith(mockSupabase, PROJECT_ID, authenticatedUser!.id);
    expect(listScriptCharacterProfiles).toHaveBeenCalledWith(mockSupabase, {
      projectId: PROJECT_ID,
      scriptLibraryId: LIBRARY_ID,
    });
  });

  it('saves only a profile and never calls Script dialogue insertion', async () => {
    const profile = {
      id: 'character-local', name: 'Sol', appearance: 'hat pixel avatar',
      avatarPreset: 'hat', hairColor: '#26202b', clothingColor: '#15803d', staging: 'right',
    };
    const response = await POST(new NextRequest('https://example.test/api/script-character-profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: PROJECT_ID, scriptLibraryId: LIBRARY_ID, profile }),
    }), undefined as never);

    expect(response.status).toBe(200);
    expect(saveScriptCharacterProfile).toHaveBeenCalledWith(mockSupabase, expect.objectContaining({
      projectId: PROJECT_ID,
      scriptLibraryId: LIBRARY_ID,
      profile: expect.objectContaining({ name: 'Sol', staging: 'right' }),
      actorUserId: authenticatedUser!.id,
    }));
  });

  it('rejects viewers before writing', async () => {
    getUserProjectRole.mockResolvedValue({ role: 'viewer' });
    const response = await POST(new NextRequest('https://example.test/api/script-character-profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        projectId: PROJECT_ID,
        scriptLibraryId: LIBRARY_ID,
        profile: { id: 'new', name: 'Sol', appearance: '', staging: 'auto' },
      }),
    }), undefined as never);

    expect(response.status).toBe(403);
    expect(saveScriptCharacterProfile).not.toHaveBeenCalled();
  });

  it.each([
    { code: '42703', message: 'column script_character_profiles.portrait_asset_id does not exist' },
    { code: 'PGRST204', message: "Could not find the 'portrait_asset_id' column of 'script_character_profiles' in the schema cache" },
    { code: '42P01', message: 'relation "public.script_character_profiles" does not exist' },
  ])('reports missing character migrations for $code instead of a generic save failure', async (error) => {
    saveScriptCharacterProfile.mockRejectedValue(error);
    const response = await POST(new NextRequest('https://example.test/api/script-character-profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        projectId: PROJECT_ID, scriptLibraryId: LIBRARY_ID,
        profile: { id: 'new', name: 'Sol', appearance: 'Long hair' },
      }),
    }), undefined as never);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      code: 'SCRIPT_CHARACTER_SCHEMA_NOT_READY',
      error: 'Character portraits are not ready. Ask an administrator to apply the Script character database migrations.',
    });
  });

  it('does not expose unrelated database errors as migration errors', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      listScriptCharacterProfiles.mockRejectedValue({ code: '42703', message: 'column private_internal_field does not exist' });
      const response = await GET(new NextRequest(
        `https://example.test/api/script-character-profiles?projectId=${PROJECT_ID}&scriptLibraryId=${LIBRARY_ID}`,
      ), undefined as never);
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: 'Script character request failed' });
    } finally {
      log.mockRestore();
    }
  });

  it.each([
    [new ScriptCharacterProfileConflictError('secret conflict detail'), 409, 'Character already exists'],
    [new ScriptCharacterProfileSourceError('secret source detail'), 422, 'Character source is unavailable. Please select a character from this project.'],
  ])('sanitizes expected profile failures %#', async (error, status, message) => {
    listScriptCharacterProfiles.mockRejectedValue(error);

    const response = await GET(new NextRequest(
      `https://example.test/api/script-character-profiles?projectId=${PROJECT_ID}&scriptLibraryId=${LIBRARY_ID}`,
    ), undefined as never);

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: message });
  });
});
