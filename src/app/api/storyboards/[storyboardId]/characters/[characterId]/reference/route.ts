import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/route-auth';
import {
  StoryboardCharacterReferenceCleanupError,
  StoryboardCharacterReferenceUploadError,
  uploadStoryboardCharacterReference,
} from '@/lib/server/storyboardCharacterReferenceUpload';
import {
  StoryboardConflictError,
  StoryboardNotFoundError,
  StoryboardPermissionError,
} from '@/lib/storyboard-system/storyboardService';

type Context = { params: Promise<{ storyboardId: string; characterId: string }> };
const uuid = z.string().uuid();
const characterIdSchema = z.string().min(1).max(200).regex(/^[^\u0000-\u001f/\\]+$/);
const revisionSchema = z.coerce.number().int().positive();
const allowedMimeTypes = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

class InvalidUploadRequestError extends Error {}

const unauthorized = () => NextResponse.json({ error: 'Authentication required' }, { status: 401 });

function errorResponse(error: unknown) {
  if (error instanceof z.ZodError || error instanceof InvalidUploadRequestError) {
    return NextResponse.json({ error: 'Invalid character portrait upload request' }, { status: 400 });
  }
  if (error instanceof StoryboardConflictError) {
    return NextResponse.json({
      error: 'Storyboard changed elsewhere. Reload before uploading again.',
    }, { status: 409 });
  }
  if (error instanceof StoryboardNotFoundError) {
    return NextResponse.json({ error: 'Storyboard or character not found' }, { status: 404 });
  }
  if (error instanceof StoryboardPermissionError) {
    return NextResponse.json({ error: 'Character portrait upload requires editor access' }, { status: 403 });
  }
  if (error instanceof StoryboardCharacterReferenceCleanupError) {
    return NextResponse.json({
      storyboard: error.storyboard,
      warning: 'Portrait was saved, but the previous portrait cleanup must be retried.',
      code: 'reference_cleanup_failed',
    }, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
  if (error instanceof StoryboardCharacterReferenceUploadError) {
    const message = error.code === 'reference_too_large'
      ? 'Character portrait must be 10 MiB or smaller'
      : error.status === 400
        ? 'Invalid character portrait'
        : 'Character portrait upload failed. The previous portrait was preserved.';
    return NextResponse.json({ error: message, code: error.code }, { status: error.status });
  }
  console.error('[api/storyboards/:storyboardId/characters/:characterId/reference]', error);
  return NextResponse.json({
    error: 'Character portrait upload failed. The previous portrait was preserved.',
  }, { status: 502 });
}

export const POST = withAuth(async function POST(
  request: NextRequest,
  { params }: Context,
  { supabase, user },
) {
  try {
    const route = await params;
    const storyboardId = uuid.parse(route.storyboardId);
    const characterId = characterIdSchema.parse(route.characterId);
    const form = await request.formData().catch(() => null);
    if (!form) throw new InvalidUploadRequestError();
    const revision = revisionSchema.parse(form.get('revision'));
    const file = form.get('file');
    if (!(file instanceof File) || !allowedMimeTypes.has(file.type)) {
      throw new InvalidUploadRequestError();
    }
    const storyboard = await uploadStoryboardCharacterReference({
      supabase,
      actorUserId: user.id,
      storyboardId,
      characterId,
      revision,
      file,
    });
    return NextResponse.json({ storyboard }, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return errorResponse(error);
  }
}, { unauthorizedResponse: unauthorized });
