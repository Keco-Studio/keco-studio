import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/route-auth';
import {
  AuthorizationError,
  getUserProjectRole,
} from '@/lib/services/authorizationService';
import {
  createScriptStoryboard,
  createStoryboard,
  listStoryboards,
  StoryboardPermissionError,
} from '@/lib/storyboard-system/storyboardService';
import { readScriptFlow } from '@/lib/server/scriptFlowEditingService';
import { buildStoryboardSourceSnapshot } from '@/lib/storyboard-system/sourceSnapshot';

const uuid = z.string().uuid();
const createInput = z.object({
  projectId: uuid,
  folderId: uuid.nullable(),
  name: z.string().trim().min(1).max(100),
  scriptLibraryId: uuid.optional(),
});

const unauthorized = () =>
  NextResponse.json({ error: 'unauthorized' }, { status: 401 });

function errorResponse(error: unknown) {
  if (error instanceof AuthorizationError || error instanceof StoryboardPermissionError) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const code = (error as { code?: string } | null)?.code;
  if (code === '23514' || error instanceof z.ZodError) {
    return NextResponse.json({ error: 'Invalid Storyboard request' }, { status: 422 });
  }
  console.error('[api/storyboards]', error);
  return NextResponse.json({ error: 'Storyboard request failed' }, { status: 500 });
}

export const GET = withAuth(async function GET(
  request: NextRequest,
  _context,
  { supabase, user },
) {
  try {
    const projectId = uuid.parse(request.nextUrl.searchParams.get('projectId'));
    await getUserProjectRole(supabase, projectId, user.id);
    return NextResponse.json({ storyboards: await listStoryboards(supabase, projectId) });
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
    const input = createInput.parse(await request.json());
    const { role } = await getUserProjectRole(supabase, input.projectId, user.id);
    if (!['owner', 'admin', 'editor'].includes(role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (input.scriptLibraryId) {
      const existing = (await listStoryboards(supabase, input.projectId))
        .filter((storyboard) => (
          storyboard.source_script_library_id === input.scriptLibraryId
        ))
        .sort((left, right) => (
          Date.parse(right.updated_at) - Date.parse(left.updated_at)
        ))[0];
      if (existing) {
        return NextResponse.json({ storyboard: existing, reused: true });
      }
    }
    const flow = input.scriptLibraryId
      ? await readScriptFlow({
          supabase,
          actorUserId: user.id,
          projectId: input.projectId,
          libraryId: input.scriptLibraryId,
        })
      : null;
    const content = flow && input.scriptLibraryId
      ? {
          ...buildStoryboardSourceSnapshot({
            libraryId: input.scriptLibraryId,
            fingerprint: flow.fingerprint,
            rows: flow.rows,
            characterProfiles: flow.characterProfiles,
          }),
          name: input.name,
        }
      : undefined;
    if (content && input.scriptLibraryId) {
      const result = await createScriptStoryboard(supabase, {
        projectId: input.projectId,
        folderId: input.folderId,
        name: input.name,
        scriptLibraryId: input.scriptLibraryId,
        content,
      });
      return NextResponse.json(
        {
          storyboard: result.storyboard,
          ...(result.reused ? { reused: true } : {}),
        },
        { status: result.reused ? 200 : 201 },
      );
    }
    const storyboard = await createStoryboard(supabase, {
      projectId: input.projectId,
      folderId: input.folderId,
      name: input.name,
      createdBy: user.id,
    });
    return NextResponse.json({ storyboard }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}, { unauthorizedResponse: unauthorized });
