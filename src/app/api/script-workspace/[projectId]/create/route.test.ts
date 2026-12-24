import { NextRequest } from 'next/server';

const createScriptWorkspace = jest.fn();
const getUserProjectRole = jest.fn();
let authenticatedUser: { id: string } | null = { id: '44444444-4444-4444-8444-444444444444' };
const supabase = {};

jest.mock('@/lib/server/scriptWorkspaceCreationService', () => ({
  createScriptWorkspace: (...args: unknown[]) => createScriptWorkspace(...args),
}));
jest.mock('@/lib/services/authorizationService', () => ({
  AuthorizationError: class AuthorizationError extends Error { name = 'AuthorizationError'; },
  getUserProjectRole: (...args: unknown[]) => getUserProjectRole(...args),
}));
jest.mock('@/lib/auth/route-auth', () => ({
  withAuth: (handler: Function, options: { unauthorizedResponse?: () => Response } = {}) =>
    async (request: NextRequest, context: unknown) => {
      if (!authenticatedUser) return options.unauthorizedResponse?.() ?? Response.json({ error: 'unauthorized' }, { status: 401 });
      return handler(request, context, { supabase, user: authenticatedUser });
    },
}));

import { POST } from './route';

const projectId = '22222222-2222-4222-8222-222222222222';
const params = { params: Promise.resolve({ projectId }) };

function post(body: unknown) {
  return POST(new NextRequest(`https://example.test/api/script-workspace/${projectId}/create`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }), params);
}

describe('POST /api/script-workspace/:projectId/create', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    authenticatedUser = { id: '44444444-4444-4444-8444-444444444444' };
    getUserProjectRole.mockResolvedValue({ role: 'editor' });
    createScriptWorkspace.mockResolvedValue({ documentId: 'document-1', libraryId: 'library-1' });
  });

  it('requires authentication', async () => {
    authenticatedUser = null;
    expect((await post({ mode: 'blank', projectId, name: 'Scene' })).status).toBe(401);
    expect(createScriptWorkspace).not.toHaveBeenCalled();
  });

  it('rejects users without project write access', async () => {
    getUserProjectRole.mockResolvedValue({ role: 'viewer' });
    expect((await post({ mode: 'blank', projectId, name: 'Scene' })).status).toBe(403);
    expect(createScriptWorkspace).not.toHaveBeenCalled();
  });

  it('rejects a body project that does not own the route resource', async () => {
    const response = await post({
      mode: 'blank',
      projectId: '33333333-3333-4333-8333-333333333333',
      name: 'Scene',
    });
    expect(response.status).toBe(400);
    expect(createScriptWorkspace).not.toHaveBeenCalled();
  });

  it.each([
    { mode: 'blank', projectId, name: 'Blank Scene' },
    { mode: 'template', projectId, name: 'Template Scene', templateId: 'dialogue' },
    { mode: 'agent', projectId, name: 'Agent Scene', prompt: 'A guide greets the player.' },
    { mode: 'import', projectId, name: 'Imported Scene', sourceText: 'Guide: Hello' },
  ])('validates and creates $mode mode', async (body) => {
    const response = await post(body);
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ documentId: 'document-1', libraryId: 'library-1' });
    expect(createScriptWorkspace).toHaveBeenCalledWith(expect.objectContaining({
      ...body,
      supabase,
      userId: authenticatedUser!.id,
    }));
  });

  it('rejects caller-supplied source text for a template', async () => {
    const response = await post({
      mode: 'template',
      projectId,
      name: 'Template Scene',
      templateId: 'dialogue',
      sourceText: 'Attacker: This must never be converted',
    });

    expect(response.status).toBe(400);
    expect(createScriptWorkspace).not.toHaveBeenCalled();
  });

  it('rejects a template identity outside the server catalog', async () => {
    const response = await post({
      mode: 'template',
      projectId,
      name: 'Unknown Template',
      templateId: 'caller-invented-template',
    });

    expect(response.status).toBe(400);
    expect(createScriptWorkspace).not.toHaveBeenCalled();
  });

  it.each([
    { mode: 'blank', projectId, name: '   ' },
    { mode: 'agent', projectId, name: 'Scene', prompt: '   ' },
    { mode: 'import', projectId, name: 'Scene', sourceText: '' },
  ])('rejects malformed $mode input before persistence', async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(createScriptWorkspace).not.toHaveBeenCalled();
  });
});
