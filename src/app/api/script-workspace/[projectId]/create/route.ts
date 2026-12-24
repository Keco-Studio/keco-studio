import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/lib/auth/route-auth';
import { createScriptWorkspace } from '@/lib/server/scriptWorkspaceCreationService';
import type { ScriptCreationRequest } from '@/lib/script-system/scriptCreation';
import {
  MAX_SCRIPT_CREATION_SOURCE_SIZE,
  SCRIPT_CREATION_TEMPLATE_IDS,
} from '@/lib/script-system/scriptCreationTemplates';
import {
  AuthorizationError,
  getUserProjectRole,
} from '@/lib/services/authorizationService';

type Params = { params: Promise<{ projectId: string }> };
export const maxDuration = 300;
const uuid = z.string().uuid();
const name = z.string().trim().min(1).max(120);
const createRequest = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('blank'), name, projectId: uuid }),
  z.object({ mode: z.literal('template'), name, projectId: uuid, templateId: z.enum(SCRIPT_CREATION_TEMPLATE_IDS) }).strict(),
  z.object({ mode: z.literal('agent'), name, projectId: uuid, prompt: z.string().trim().min(1).max(4000) }),
  z.object({ mode: z.literal('import'), name, projectId: uuid, sourceText: z.string().min(1).max(MAX_SCRIPT_CREATION_SOURCE_SIZE) }),
]);

const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });

export const POST = withAuth(async function POST(
  request,
  { params }: Params,
  { supabase, user }
) {
  const { projectId } = await params;
  const body = await request.json().catch(() => null);
  const parsed = createRequest.safeParse(body);
  if (!parsed.success || parsed.data.projectId !== projectId) {
    return NextResponse.json({ error: 'Invalid Script creation request' }, { status: 400 });
  }

  try {
    const { role } = await getUserProjectRole(supabase, projectId, user.id);
    if (role !== 'admin' && role !== 'editor') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const result = await createScriptWorkspace({
      ...(parsed.data as ScriptCreationRequest),
      supabase,
      userId: user.id,
      signal: request.signal,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof AuthorizationError || (error as { code?: string }).code === '42501') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const message = error instanceof Error ? error.message : 'Failed to create Script';
    const status = /already exists/i.test(message) ? 409 : 500;
    console.error('[POST /api/script-workspace/:projectId/create]', error);
    return NextResponse.json({ error: message.slice(0, 1000) }, { status });
  }
}, { unauthorizedResponse: unauthorized });
