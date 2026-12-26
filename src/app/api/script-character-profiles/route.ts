import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/route-auth';
import { AuthorizationError, getUserProjectRole } from '@/lib/services/authorizationService';
import {
  listScriptCharacterProfiles,
  saveScriptCharacterProfile,
  ScriptCharacterProfileConflictError,
  ScriptCharacterProfileSourceError,
} from '@/lib/server/scriptCharacterProfilesService';

const uuid = z.string().uuid();
const profileInput = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(16),
  appearance: z.string().max(500).default(''),
  avatarPreset: z.enum(['man', 'lass', 'hat']).optional(),
  hairColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  clothingColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  staging: z.enum(['auto', 'left', 'right']).optional(),
  sourceLibraryId: uuid.optional(),
  sourceAssetId: uuid.optional(),
});
const saveInput = z.object({
  projectId: uuid,
  scriptLibraryId: uuid,
  profile: profileInput,
});
const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });

function errorResponse(error: unknown) {
  if (error instanceof AuthorizationError) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (error instanceof ScriptCharacterProfileConflictError) {
    return NextResponse.json({ error: 'Character already exists' }, { status: 409 });
  }
  if (error instanceof ScriptCharacterProfileSourceError) {
    return NextResponse.json({
      error: 'Character source is unavailable. Please select a character from this project.',
    }, { status: 422 });
  }
  if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid character profile' }, { status: 422 });
  const databaseError = error && typeof error === 'object' ? error as { code?: unknown; message?: unknown } : null;
  const code = typeof databaseError?.code === 'string' ? databaseError.code : '';
  const message = typeof databaseError?.message === 'string' ? databaseError.message : '';
  if (['42703', '42P01', 'PGRST204', 'PGRST205'].includes(code) && message.includes('script_character_profiles')) {
    return NextResponse.json({
      code: 'SCRIPT_CHARACTER_SCHEMA_NOT_READY',
      error: 'Character portraits are not ready. Ask an administrator to apply the Script character database migrations.',
    }, { status: 503 });
  }
  console.error('[api/script-character-profiles]', { code, message });
  return NextResponse.json({ error: 'Script character request failed' }, { status: 500 });
}

export const GET = withAuth(async function GET(
  request: NextRequest,
  _context,
  { supabase, user },
) {
  try {
    const projectId = uuid.parse(request.nextUrl.searchParams.get('projectId'));
    const scriptLibraryId = uuid.parse(request.nextUrl.searchParams.get('scriptLibraryId'));
    await getUserProjectRole(supabase, projectId, user.id);
    return NextResponse.json(await listScriptCharacterProfiles(supabase, { projectId, scriptLibraryId }));
  } catch (error) {
    return errorResponse(error);
  }
}, { unauthorizedResponse: unauthorized });

export const POST = withAuth(async function POST(
  request: NextRequest,
  _context,
  { supabase, user },
) {
  try {
    const input = saveInput.parse(await request.json());
    const { role } = await getUserProjectRole(supabase, input.projectId, user.id);
    if (!['owner', 'admin', 'editor'].includes(role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const character = await saveScriptCharacterProfile(supabase, {
      projectId: input.projectId!,
      scriptLibraryId: input.scriptLibraryId!,
      profile: input.profile! as Parameters<typeof saveScriptCharacterProfile>[1]['profile'],
      actorUserId: user.id,
    });
    return NextResponse.json({ character });
  } catch (error) {
    return errorResponse(error);
  }
}, { unauthorizedResponse: unauthorized });
