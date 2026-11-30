import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/route-auth';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';
import {
  deleteStoryboardTemplate,
  overwriteStoryboardTemplate,
  StoryboardTemplateConflictError,
} from '@/lib/storyboard-system/templateService';

type Context = { params: Promise<{ templateId: string }> };
const uuid = z.string().uuid();
const inputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  content: z.unknown(),
}).strict();
const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });
function errorResponse(error: unknown) {
  if (error instanceof StoryboardTemplateConflictError) return NextResponse.json({ error: 'Template name already exists' }, { status: 409 });
  if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid template request' }, { status: 422 });
  if ((error as { code?: string } | null)?.code === '42501') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  console.error('[api/storyboard-templates/:templateId]', error);
  return NextResponse.json({ error: 'Template request failed' }, { status: 500 });
}

export const PATCH = withAuth(async function PATCH(request: NextRequest, { params }: Context, { supabase }) {
  try {
    const templateId = uuid.parse((await params).templateId);
    const input = inputSchema.parse(await request.json());
    return NextResponse.json({ template: await overwriteStoryboardTemplate(supabase, {
      templateId, name: input.name, content: input.content as StoryboardContent,
    }) });
  } catch (error) { return errorResponse(error); }
}, { unauthorizedResponse: unauthorized });

export const DELETE = withAuth(async function DELETE(_request: NextRequest, { params }: Context, { supabase }) {
  try {
    const templateId = uuid.parse((await params).templateId);
    await deleteStoryboardTemplate(supabase, templateId);
    return new NextResponse(null, { status: 204 });
  } catch (error) { return errorResponse(error); }
}, { unauthorizedResponse: unauthorized });
