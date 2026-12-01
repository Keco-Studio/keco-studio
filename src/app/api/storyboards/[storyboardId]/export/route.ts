import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/route-auth';
import { renderStoryboardHtml } from '@/lib/storyboard-system/exportHtml';
import {
  getStoryboard,
  StoryboardNotFoundError,
  StoryboardPermissionError,
} from '@/lib/storyboard-system/storyboardService';

type Context = { params: Promise<{ storyboardId: string }> };
const uuid = z.string().uuid();
const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });

function safeFilename(name: string) {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim() || 'Storyboard';
}

export const GET = withAuth(async function GET(
  request: NextRequest,
  { params }: Context,
  { supabase },
) {
  try {
    const storyboardId = uuid.parse((await params).storyboardId);
    const storyboard = await getStoryboard(supabase, storyboardId);
    const shotIdResult = z.string().min(1).max(200).optional().safeParse(
      request.nextUrl.searchParams.get('shotId') ?? undefined,
    );
    if (!shotIdResult.success) {
      return NextResponse.json({ error: 'Invalid shot id' }, { status: 400 });
    }
    const shotId = shotIdResult.data;
    const selectedShot = shotId
      ? storyboard.content.shots.find((shot) => shot.id === shotId)
      : undefined;
    if (shotId && !selectedShot) {
      return NextResponse.json({ error: 'Shot not found' }, { status: 404 });
    }
    const visibleCharacterIds = new Set(selectedShot?.visibleCharacterIds ?? []);
    const content = selectedShot ? {
      ...storyboard.content,
      characters: storyboard.content.characters.filter((character) => visibleCharacterIds.has(character.id)),
      shots: [{ ...selectedShot, branches: [] }],
    } : storyboard.content;
    const references = new Map<string, string>();
    for (const character of content.characters) {
      if (character.reference) references.set(character.reference.path, character.reference.mimeType);
    }
    for (const shot of content.shots) {
      if (shot.artwork) references.set(shot.artwork.path, shot.artwork.mimeType);
      if (shot.backdrop) references.set(shot.backdrop.path, shot.backdrop.mimeType);
    }

    const expectedPath = `/${storyboard.project_id}/storyboards/${storyboard.id}/`;
    const assetDataUrls = new Map<string, string>();
    for (const [path, mimeType] of references) {
      if (path.includes('..') || !path.includes(expectedPath)) {
        return NextResponse.json({ error: 'Storyboard contains an invalid media reference' }, { status: 422 });
      }
      const { data, error } = await supabase.storage.from('project-assets').download(path);
      if (error || !data) {
        return NextResponse.json({ error: 'A referenced Storyboard image is unavailable' }, { status: 502 });
      }
      const bytes = Buffer.from(await data.arrayBuffer());
      assetDataUrls.set(path, `data:${mimeType};base64,${bytes.toString('base64')}`);
    }

    const html = renderStoryboardHtml(content, { assetDataUrls });
    return new NextResponse(html, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-disposition': `attachment; filename="${safeFilename(storyboard.name)}.html"`,
        'cache-control': 'private, no-store',
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid Storyboard id' }, { status: 400 });
    if (error instanceof StoryboardNotFoundError) return NextResponse.json({ error: 'Storyboard not found' }, { status: 404 });
    if (error instanceof StoryboardPermissionError) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    console.error('[api/storyboards/:storyboardId/export]', error);
    return NextResponse.json({ error: 'Storyboard export failed' }, { status: 500 });
  }
}, { unauthorizedResponse: unauthorized });
