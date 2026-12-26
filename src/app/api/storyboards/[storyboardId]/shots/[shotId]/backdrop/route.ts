import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/route-auth';
import {
  StoryboardShotBackdropCleanupError,
  StoryboardShotBackdropUploadError,
  uploadStoryboardShotBackdrop,
} from '@/lib/server/storyboardShotBackdropUpload';
import {
  StoryboardConflictError,
  StoryboardNotFoundError,
  StoryboardPermissionError,
} from '@/lib/storyboard-system/storyboardService';

type Context = { params: Promise<{ storyboardId: string; shotId: string }> };
const uuid = z.string().uuid();
const shotIdSchema = z.string().min(1).max(200).regex(/^[^\u0000-\u001f/\\]+$/);
const revisionSchema = z.coerce.number().int().positive();
const allowedMimeTypes = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

class InvalidUploadRequestError extends Error {}

const unauthorized = () => NextResponse.json({ error: 'Authentication required' }, { status: 401 });

function errorResponse(error: unknown) {
  if (error instanceof z.ZodError || error instanceof InvalidUploadRequestError) {
    return NextResponse.json({ error: 'Invalid shot backdrop upload request' }, { status: 400 });
  }
  if (error instanceof StoryboardConflictError) {
    return NextResponse.json({
      error: 'Storyboard changed elsewhere. Reload before uploading again.',
    }, { status: 409 });
  }
  if (error instanceof StoryboardNotFoundError) {
    return NextResponse.json({ error: 'Storyboard or shot not found' }, { status: 404 });
  }
  if (error instanceof StoryboardPermissionError) {
    return NextResponse.json({ error: 'Backdrop upload requires editor access' }, { status: 403 });
  }
  if (error instanceof StoryboardShotBackdropCleanupError) {
    return NextResponse.json({
      storyboard: error.storyboard,
      warning: 'Backdrop was saved, but previous media cleanup must be retried.',
      code: 'backdrop_cleanup_failed',
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (error instanceof StoryboardShotBackdropUploadError) {
    const message = error.code === 'backdrop_too_large'
      ? 'Shot backdrop must be 10 MiB or smaller'
      : error.status === 400
        ? 'Invalid shot backdrop'
        : 'Shot backdrop upload failed. Previous media was preserved.';
    return NextResponse.json({ error: message, code: error.code }, { status: error.status });
  }
  console.error('[api/storyboards/:storyboardId/shots/:shotId/backdrop]', error);
  return NextResponse.json({
    error: 'Shot backdrop upload failed. Previous media was preserved.',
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
    const shotId = shotIdSchema.parse(route.shotId);
    const form = await request.formData().catch(() => null);
    if (!form) throw new InvalidUploadRequestError();
    const revision = revisionSchema.parse(form.get('revision'));
    const file = form.get('file');
    if (!(file instanceof File) || !allowedMimeTypes.has(file.type)) {
      throw new InvalidUploadRequestError();
    }
    const storyboard = await uploadStoryboardShotBackdrop({
      supabase,
      actorUserId: user.id,
      storyboardId,
      shotId,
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
