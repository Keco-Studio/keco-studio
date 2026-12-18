import { NextRequest } from 'next/server';

const listStoryboardTemplates = jest.fn();
const createStoryboardTemplate = jest.fn();
const overwriteStoryboardTemplate = jest.fn();
const deleteStoryboardTemplate = jest.fn();
let authenticated = true;

class StoryboardTemplateConflictError extends Error {}
jest.mock('@/lib/auth/route-auth', () => ({
  withAuth: (handler: Function) => async (request: NextRequest, context: unknown) => {
    if (!authenticated) return Response.json({ error: 'unauthorized' }, { status: 401 });
    return handler(request, context, { supabase: { client: 'supabase' }, user: { id: 'user-1' } });
  },
}));
jest.mock('@/lib/storyboard-system/templateService', () => ({
  StoryboardTemplateConflictError,
  listStoryboardTemplates: (...args: unknown[]) => listStoryboardTemplates(...args),
  createStoryboardTemplate: (...args: unknown[]) => createStoryboardTemplate(...args),
  overwriteStoryboardTemplate: (...args: unknown[]) => overwriteStoryboardTemplate(...args),
  deleteStoryboardTemplate: (...args: unknown[]) => deleteStoryboardTemplate(...args),
}));

import { GET, POST } from '@/app/api/storyboard-templates/route';
import { PATCH, DELETE } from '@/app/api/storyboard-templates/[templateId]/route';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const TEMPLATE_ID = '22222222-2222-4222-8222-222222222222';
const content = { version: 1, name: 'Door', directorNotes: '', dialogue: [], characters: [], shots: [], source: null };

describe('Storyboard template API', () => {
  beforeEach(() => {
    authenticated = true;
    listStoryboardTemplates.mockReset().mockResolvedValue([{ id: TEMPLATE_ID, name: 'Door' }]);
    createStoryboardTemplate.mockReset().mockResolvedValue({ id: TEMPLATE_ID, name: 'Door' });
    overwriteStoryboardTemplate.mockReset().mockResolvedValue({ id: TEMPLATE_ID, name: 'Door v2' });
    deleteStoryboardTemplate.mockReset().mockResolvedValue(undefined);
  });

  it('lists and creates project-scoped templates', async () => {
    const listed = await GET(new NextRequest(`https://example.test/api/storyboard-templates?projectId=${PROJECT_ID}`), {} as never);
    expect(listed.status).toBe(200);
    const created = await POST(new NextRequest('https://example.test/api/storyboard-templates', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: PROJECT_ID, name: 'Door', content }),
    }), {} as never);
    expect(created.status).toBe(201);
    expect(createStoryboardTemplate).toHaveBeenCalledWith({ client: 'supabase' }, {
      projectId: PROJECT_ID, createdBy: 'user-1', name: 'Door', content,
    });
  });

  it('returns 409 for a case-insensitive duplicate name', async () => {
    createStoryboardTemplate.mockRejectedValue(new StoryboardTemplateConflictError());
    const response = await POST(new NextRequest('https://example.test/api/storyboard-templates', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: PROJECT_ID, name: 'door', content }),
    }), {} as never);
    expect(response.status).toBe(409);
  });

  it('overwrites and deletes only an explicitly addressed template', async () => {
    const context = { params: Promise.resolve({ templateId: TEMPLATE_ID }) };
    expect((await PATCH(new NextRequest(`https://example.test/api/storyboard-templates/${TEMPLATE_ID}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Door v2', content }),
    }), context)).status).toBe(200);
    expect((await DELETE(new NextRequest(`https://example.test/api/storyboard-templates/${TEMPLATE_ID}`, { method: 'DELETE' }), context)).status).toBe(204);
  });
});
