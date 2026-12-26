import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/route-auth';
import {
  generateStoryboardAction,
  StoryboardGenerationCleanupError,
  StoryboardGenerationError,
  type StoryboardGenerationAction,
} from '@/lib/server/storyboardGeneration';
import {
  StoryboardConflictError,
  StoryboardNotFoundError,
  StoryboardPermissionError,
} from '@/lib/storyboard-system/storyboardService';

type Context = { params: Promise<{ storyboardId: string }> };
const uuid = z.string().uuid();
const revision = z.number().int().positive();
const brief = z.string().max(1000);
const inputSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('directions'),
    revision,
    brief: brief.trim().min(1),
  }).strict(),
  z.object({
    action: z.literal('character-profile'),
    revision,
    brief,
  }).strict(),
  z.object({
    action: z.literal('character-reference'),
    revision,
    characterId: z.string().min(1).max(200),
  }).strict(),
  z.object({
    action: z.literal('shot-artwork'),
    revision,
    shotId: z.string().min(1).max(200),
    brief,
  }).strict(),
]);

const unauthorized = () =>
  NextResponse.json({ error: 'unauthorized' }, { status: 401 });

function errorResponse(error: unknown) {
  if (error instanceof z.ZodError || error instanceof SyntaxError) {
    return NextResponse.json({ error: 'Invalid Storyboard generation request' }, { status: 400 });
  }
  if (error instanceof StoryboardConflictError) {
    return NextResponse.json(
      { error: 'Storyboard was changed elsewhere. Reload before generating again.' },
      { status: 409 },
    );
  }
  if (error instanceof StoryboardNotFoundError) {
    return NextResponse.json({ error: 'Storyboard not found' }, { status: 404 });
  }
  if (error instanceof StoryboardPermissionError) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (error instanceof StoryboardGenerationCleanupError) {
    return NextResponse.json({
      storyboard: error.storyboard,
      warning: 'Artwork was saved, but previous media cleanup must be retried.',
      code: 'generation_cleanup_failed',
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (error instanceof StoryboardGenerationError) {
    console.error('[api/storyboards/:storyboardId/generate]', error);
    return NextResponse.json({
      error: error.status === 404
        ? 'Storyboard generation target not found'
        : 'Storyboard generation failed. The previous file was preserved.',
    }, { status: error.status });
  }
  console.error('[api/storyboards/:storyboardId/generate]', error);
  return NextResponse.json(
    { error: 'Storyboard generation failed. The previous file was preserved.' },
    { status: 502 },
  );
}

export const POST = withAuth(async function POST(
  request: NextRequest,
  { params }: Context,
  { supabase, user },
) {
  try {
    const storyboardId = uuid.parse((await params).storyboardId);
    const input = inputSchema.parse(await request.json()) as StoryboardGenerationAction;
    const storyboard = await generateStoryboardAction({
      supabase,
      actorUserId: user.id,
      storyboardId,
      signal: request.signal,
    }, input);
    return NextResponse.json({ storyboard });
  } catch (error) {
    return errorResponse(error);
  }
}, { unauthorizedResponse: unauthorized });
