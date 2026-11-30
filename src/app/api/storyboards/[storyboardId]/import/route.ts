import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/route-auth';
import {
  StoryboardNotFoundError,
  StoryboardPermissionError,
} from '@/lib/storyboard-system/storyboardService';
import {
  applyStoryboardImport,
  previewStoryboardImport,
  StoryboardImportChangedError,
} from '@/lib/server/storyboardImportService';

type Context = { params: Promise<{ storyboardId: string }> };
const uuid = z.string().uuid();
const inputSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('preview'),
    scriptLibraryId: uuid,
  }).strict(),
  z.object({
    mode: z.literal('apply'),
    scriptLibraryId: uuid,
    expectedRevision: z.number().int().positive(),
    expectedFingerprint: z.string().min(1).max(500),
  }).strict(),
]);

const unauthorized = () =>
  NextResponse.json({ error: 'unauthorized' }, { status: 401 });

function errorResponse(error: unknown) {
  if (error instanceof z.ZodError || error instanceof SyntaxError) {
    return NextResponse.json({ error: 'Invalid Storyboard import request' }, { status: 400 });
  }
  if (error instanceof StoryboardImportChangedError) {
    return NextResponse.json(
      { error: 'The Script or Storyboard changed. Preview the import again.' },
      { status: 409 },
    );
  }
  if (error instanceof StoryboardNotFoundError) {
    return NextResponse.json({ error: 'Storyboard not found' }, { status: 404 });
  }
  const code = (error as { code?: string } | null)?.code;
  if (error instanceof StoryboardPermissionError || code === '42501') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (code === 'P0002') {
    return NextResponse.json({ error: 'Script not found' }, { status: 404 });
  }
  if (code === 'PT409' || code === 'SB409') {
    return NextResponse.json(
      { error: 'The Script or Storyboard changed. Preview the import again.' },
      { status: 409 },
    );
  }
  console.error('[api/storyboards/:storyboardId/import]', error instanceof Error
    ? { name: error.name, message: error.message, stack: error.stack }
    : error);
  return NextResponse.json({ error: 'Storyboard import failed' }, { status: 500 });
}

export const POST = withAuth(async function POST(
  request: NextRequest,
  { params }: Context,
  { supabase, user },
) {
  try {
    const storyboardId = uuid.parse((await params).storyboardId);
    const input = inputSchema.parse(await request.json());
    const scope = {
      supabase,
      actorUserId: user.id,
      storyboardId,
      scriptLibraryId: input.scriptLibraryId,
    };

    if (input.mode === 'preview') {
      return NextResponse.json({ preview: await previewStoryboardImport(scope) });
    }

    return NextResponse.json({
      storyboard: await applyStoryboardImport({
        ...scope,
        expectedRevision: input.expectedRevision,
        expectedFingerprint: input.expectedFingerprint,
      }),
    });
  } catch (error) {
    return errorResponse(error);
  }
}, { unauthorizedResponse: unauthorized });
