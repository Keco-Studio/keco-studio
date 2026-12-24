import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/route-auth';
import {
  deleteStoryboard,
  getStoryboard,
  saveStoryboard,
  StoryboardConflictError,
  StoryboardNotFoundError,
  StoryboardPermissionError,
  updateStoryboardMetadata,
} from '@/lib/storyboard-system/storyboardService';
import {
  parseStoryboardContent,
  type StoryboardAssetReference,
  type StoryboardContent,
} from '@/lib/storyboard-system/schema';

type Context = { params: Promise<{ storyboardId: string }> };
const uuid = z.string().uuid();
const saveInput = z.object({
  revision: z.number().int().positive(),
  content: z.unknown(),
});
const metadataInput = z.object({
  revision: z.number().int().positive(),
  name: z.string().trim().min(1).max(100),
  folderId: uuid.nullable(),
});

class StoryboardMediaReferenceError extends Error {}

function sameAssetReference(
  left: StoryboardAssetReference | undefined,
  right: StoryboardAssetReference | undefined,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function assertNoClientAuthoredMedia(
  current: StoryboardContent,
  incoming: StoryboardContent,
): void {
  const currentCharacters = new Map(current.characters.map((character) => [character.id, character]));
  for (const character of incoming.characters) {
    if (character.reference && !sameAssetReference(
      character.reference,
      currentCharacters.get(character.id)?.reference,
    )) {
      throw new StoryboardMediaReferenceError();
    }
  }
  const currentShots = new Map(current.shots.map((shot) => [shot.id, shot]));
  for (const shot of incoming.shots) {
    const currentShot = currentShots.get(shot.id);
    if (
      (shot.artwork && !sameAssetReference(shot.artwork, currentShot?.artwork))
      || (shot.backdrop && !sameAssetReference(shot.backdrop, currentShot?.backdrop))
    ) {
      throw new StoryboardMediaReferenceError();
    }
  }
}

const unauthorized = () =>
  NextResponse.json({ error: 'unauthorized' }, { status: 401 });

function errorResponse(error: unknown) {
  if (error instanceof StoryboardConflictError) {
    return NextResponse.json(
      { error: 'Storyboard was changed elsewhere. Reload before saving again.' },
      { status: 409 },
    );
  }
  if (error instanceof StoryboardNotFoundError) {
    return NextResponse.json({ error: 'Storyboard not found' }, { status: 404 });
  }
  if (error instanceof StoryboardPermissionError) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (error instanceof StoryboardMediaReferenceError) {
    return NextResponse.json({ error: 'Invalid Storyboard media reference' }, { status: 422 });
  }
  if (error instanceof z.ZodError || (error as { code?: string } | null)?.code === '23514') {
    return NextResponse.json({ error: 'Invalid Storyboard request' }, { status: 422 });
  }
  console.error('[api/storyboards/:storyboardId]', error);
  return NextResponse.json({ error: 'Storyboard request failed' }, { status: 500 });
}

export const GET = withAuth(async function GET(
  _request: NextRequest,
  { params }: Context,
  { supabase },
) {
  try {
    const storyboardId = uuid.parse((await params).storyboardId);
    return NextResponse.json({ storyboard: await getStoryboard(supabase, storyboardId) });
  } catch (error) {
    return errorResponse(error);
  }
}, { unauthorizedResponse: unauthorized });

export const PATCH = withAuth(async function PATCH(
  request: NextRequest,
  { params }: Context,
  { supabase },
) {
  try {
    const storyboardId = uuid.parse((await params).storyboardId);
    const body = await request.json();
    const hasContent =
      typeof body === 'object' && body !== null && 'content' in body;
    let storyboard;
    if (hasContent) {
      const parsed = saveInput.parse(body);
      const current = await getStoryboard(supabase, storyboardId);
      if (current.revision !== parsed.revision) throw new StoryboardConflictError();
      const content = parseStoryboardContent(parsed.content);
      assertNoClientAuthoredMedia(current.content, content);
      storyboard = await saveStoryboard(supabase, {
        storyboardId,
        revision: parsed.revision,
        content,
      });
    } else {
      const parsed = metadataInput.parse(body);
      storyboard = await updateStoryboardMetadata(supabase, {
        storyboardId,
        revision: parsed.revision,
        name: parsed.name,
        folderId: parsed.folderId,
      });
    }
    return NextResponse.json({ storyboard });
  } catch (error) {
    return errorResponse(error);
  }
}, { unauthorizedResponse: unauthorized });

export const DELETE = withAuth(async function DELETE(
  _request: NextRequest,
  { params }: Context,
  { supabase },
) {
  try {
    const storyboardId = uuid.parse((await params).storyboardId);
    await deleteStoryboard(supabase, storyboardId);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}, { unauthorizedResponse: unauthorized });
