import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/route-auth';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';
import {
  createStoryboardTemplate,
  listStoryboardTemplates,
  StoryboardTemplateConflictError,
} from '@/lib/storyboard-system/templateService';

const uuid = z.string().uuid();
const inputSchema = z.object({
  projectId: uuid,
  name: z.string().trim().min(1).max(100),
  content: z.unknown(),
}).strict();
const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });

function errorResponse(error: unknown) {
  if (error instanceof StoryboardTemplateConflictError) return NextResponse.json({ error: 'Template name already exists' }, { status: 409 });
  if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid template request' }, { status: 422 });
  if ((error as { code?: string } | null)?.code === '42501') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  console.error('[api/storyboard-templates]', error);
  return NextResponse.json({ error: 'Template request failed' }, { status: 500 });
}

export const GET = withAuth(async function GET(request: NextRequest, _context, { supabase }) {
  try {
    const projectId = uuid.parse(request.nextUrl.searchParams.get('projectId'));
    return NextResponse.json({ templates: await listStoryboardTemplates(supabase, projectId) });
  } catch (error) { return errorResponse(error); }
}, { unauthorizedResponse: unauthorized });

export const POST = withAuth(async function POST(request: NextRequest, _context, { supabase, user }) {
  try {
    const input = inputSchema.parse(await request.json());
    const template = await createStoryboardTemplate(supabase, {
      projectId: input.projectId,
      createdBy: user.id,
      name: input.name,
      content: input.content as StoryboardContent,
    });
    return NextResponse.json({ template }, { status: 201 });
  } catch (error) { return errorResponse(error); }
}, { unauthorizedResponse: unauthorized });
