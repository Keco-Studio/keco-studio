import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/route-auth';
import { AuthorizationError, getUserProjectRole } from '@/lib/services/authorizationService';
import { canonicalProjectAssetMimeType, projectAssetExtensionMatches, projectAssetMaxBytes } from '@/lib/services/projectAssetUploadContract';
import { saveScriptCharacterPortrait } from '@/lib/server/scriptCharacterPortraitService';
import { StorageQuotaError } from '@/lib/server/storageQuota';
import { StoryboardImageGenerationError } from '@/lib/server/storyboardImageErrors';

export const runtime = 'nodejs';
export const maxDuration = 120;
type Context = { params: Promise<{ characterId: string }> };
const uuid = z.string().uuid();
const noStore = { 'Cache-Control': 'private, no-store' };
const unauthorized = () => NextResponse.json({ error: 'Authentication required' }, { status: 401, headers: noStore });

function failure(error: unknown) {
  if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid portrait request' }, { status: 400, headers: noStore });
  if (error instanceof AuthorizationError) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
  if (error instanceof StoryboardImageGenerationError) return NextResponse.json({
    code: error.code,
    error: `${error.publicMessage} Your existing portrait was preserved.`,
  }, { status: error.status, headers: noStore });
  if (error instanceof StorageQuotaError) return NextResponse.json({ error: error.code }, {
    status: error.code === 'STORAGE_PROJECT_FORBIDDEN' ? 403 : error.code === 'STORAGE_QUOTA_EXCEEDED' ? 409 : 503,
    headers: noStore,
  });
  console.error('[api/script-character-profiles/portrait]', error);
  return NextResponse.json({ error: 'Portrait request failed. Your existing portrait was preserved. Please retry.' }, { status: 502, headers: noStore });
}

export const POST = withAuth(async function POST(request: NextRequest, { params }: Context, { supabase, user }) {
  try {
    const characterId = uuid.parse((await params).characterId);
    const { data: profile, error } = await supabase.from('script_character_profiles')
      .select('id,project_id,name,appearance,avatar_preset,hair_color,clothing_color')
      .eq('id', characterId).maybeSingle();
    if (error) throw error;
    if (!profile) return NextResponse.json({ error: 'Character not found' }, { status: 404, headers: noStore });
    const { role } = await getUserProjectRole(supabase, profile.project_id, user.id);
    if (!['owner', 'admin', 'editor'].includes(role)) {
      return NextResponse.json({ error: 'Editor access required' }, { status: 403, headers: noStore });
    }
    let file: File | undefined;
    if (request.headers.get('content-type')?.includes('multipart/form-data')) {
      const candidate = (await request.formData().catch(() => null))?.get('file');
      if (!(candidate instanceof File)) return NextResponse.json({ error: 'Portrait file required' }, { status: 400, headers: noStore });
      const mime = canonicalProjectAssetMimeType(candidate.type);
      if (!mime || !['image/png', 'image/jpeg', 'image/webp'].includes(mime)
        || !projectAssetExtensionMatches(candidate.name, mime) || candidate.size < 1) {
        return NextResponse.json({ error: 'Choose a PNG, JPEG or WebP image' }, { status: 400, headers: noStore });
      }
      if (candidate.size > projectAssetMaxBytes(mime)) {
        return NextResponse.json({ error: 'Portrait must be 10 MiB or smaller' }, { status: 413, headers: noStore });
      }
      file = candidate;
    } else {
      z.object({ action: z.literal('generate') }).parse(await request.json().catch(() => null));
    }
    const character = await saveScriptCharacterPortrait({ supabase, actorUserId: user.id, profile, file, signal: request.signal });
    return NextResponse.json({ character }, { headers: noStore });
  } catch (error) {
    return failure(error);
  }
}, { unauthorizedResponse: unauthorized });

export const GET = withAuth(async function GET(_request: NextRequest, { params }: Context, { supabase, user }) {
  try {
    const characterId = uuid.parse((await params).characterId);
    const { data: profile, error } = await supabase.from('script_character_profiles')
      .select('project_id,portrait_asset_id').eq('id', characterId).maybeSingle();
    if (error) throw error;
    if (!profile?.portrait_asset_id) return NextResponse.json({ error: 'Portrait not found' }, { status: 404, headers: noStore });
    await getUserProjectRole(supabase, profile.project_id, user.id);
    const { data: asset, error: assetError } = await supabase.from('project_game_assets')
      .select('storage_bucket,storage_path,mime_type').eq('id', profile.portrait_asset_id)
      .eq('project_id', profile.project_id).eq('category', 'character').maybeSingle();
    if (assetError) throw assetError;
    if (!asset || asset.storage_bucket !== 'project-assets' || !['image/png', 'image/jpeg', 'image/webp'].includes(asset.mime_type)
      || asset.storage_path?.includes('..') || asset.storage_path?.split('/')[1] !== profile.project_id) {
      return NextResponse.json({ error: 'Portrait unavailable' }, { status: 404, headers: noStore });
    }
    const { data, error: downloadError } = await supabase.storage.from('project-assets').download(asset.storage_path);
    if (downloadError || !data) throw downloadError ?? new Error('Portrait unavailable');
    return new NextResponse(new Uint8Array(await data.arrayBuffer()), {
      headers: { ...noStore, 'Content-Type': asset.mime_type, 'X-Content-Type-Options': 'nosniff' },
    });
  } catch (error) {
    return failure(error);
  }
}, { unauthorizedResponse: unauthorized });
