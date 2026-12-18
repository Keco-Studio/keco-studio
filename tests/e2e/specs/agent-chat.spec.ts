import { expect, test, type Page, type Route } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Document, Packer, Paragraph } from 'docx';
import { AgentPage } from '../pages/agent.page';
import { LoginPage } from '../pages/login.page';
import { captureAssistantShell, toolEvents } from '../helpers/global-assistant';
import {
  createProjectFixture,
  createTemporaryUser,
  deleteTemporaryUser,
  getE2EAdminClient,
  removeProjectFixture,
  type TemporaryUser,
} from '../utils/supabase-admin';

function sse(...events: Array<Record<string, unknown>>): string {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
}

async function fulfillAgentStream(
  route: Route,
  conversationId: string,
  events: Array<Record<string, unknown>>
): Promise<void> {
  await route.fulfill({
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'X-Conversation-Id': conversationId,
    },
    body: sse(...events, { type: 'done' }),
  });
}

test.describe('Agent chat', () => {
  test.describe.configure({ mode: 'serial', timeout: 120000 });

  let admin: SupabaseClient;
  let owner: TemporaryUser;
  let projectId: string;
  let firstDocumentId: string;
  let secondDocumentId: string;

  async function openProject(page: Page): Promise<AgentPage> {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(owner);
    await loginPage.expectLoginSuccess();
    // Avoid opening a panel during the project root's canonical redirect.
    await page.goto(`/${projectId}/recent`);
    const agent = new AgentPage(page);
    await agent.open();
    return agent;
  }

  test.beforeAll(async () => {
    admin = getE2EAdminClient();
    owner = await createTemporaryUser(admin, 'agent-chat-owner');
    projectId = await createProjectFixture(admin, owner.id, { addOwnerMembership: true });
    const { data, error } = await admin
      .from('documents')
      .insert([
        { project_id: projectId, name: 'Agent Current Document One', content: '', created_by: owner.id },
        { project_id: projectId, name: 'Agent Current Document Two', content: '', created_by: owner.id },
      ])
      .select('id');
    if (error || !data || data.length !== 2) {
      throw error ?? new Error('Could not create agent document fixtures');
    }
    [firstDocumentId, secondDocumentId] = data.map((row) => row.id);
  });

  test.afterAll(async () => {
    if (projectId) await removeProjectFixture(admin, projectId);
    if (owner) await deleteTemporaryUser(admin, owner);
  });

  test('renders a streamed assistant response', async ({ page }) => {
    await page.route('**/api/agent-chat', async (route) => {
      const body = route.request().postDataJSON() as { projectId?: string; message?: string };
      expect(body).toMatchObject({ projectId, message: 'Give me a status update' });
      await fulfillAgentStream(route, crypto.randomUUID(), [
        { type: 'text_delta', content: 'Project status: ' },
        { type: 'text_delta', content: 'ready for review.' },
      ]);
    });

    const agent = await openProject(page);
    await agent.send('Give me a status update');

    await expect(page.getByTestId('agent-message-assistant')).toContainText(
      'Project status: ready for review.'
    );
  });

  test('stops a pending response, restores the composer draft, and ignores late events', async ({ page }) => {
    const prompt = 'Keep this draft after stopping';
    let releaseResponse!: () => void;
    let markIntercepted!: () => void;
    let markRouteSettled!: () => void;
    const responseGate = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    const intercepted = new Promise<void>((resolve) => {
      markIntercepted = resolve;
    });
    const routeSettled = new Promise<void>((resolve) => {
      markRouteSettled = resolve;
    });

    await page.route('**/api/agent-chat', async (route) => {
      expect(route.request().postDataJSON()).toMatchObject({ projectId, message: prompt });
      markIntercepted();
      await responseGate;
      try {
        await fulfillAgentStream(route, crypto.randomUUID(), [
          { type: 'text_delta', content: 'This delayed response must be ignored.' },
        ]);
      } catch {
        // Chromium may cancel the intercepted route immediately after AbortController.abort().
      } finally {
        markRouteSettled();
      }
    });

    const agent = await openProject(page);
    await agent.send(prompt);
    await intercepted;

    await expect(agent.sendButton).toHaveAttribute('aria-label', 'Stop generating');
    await agent.sendButton.click();
    await expect(agent.sendButton).toHaveAttribute('aria-label', 'Send message');
    await expect(agent.input).toHaveValue(prompt);
    await expect(page.getByTestId('agent-message-user').filter({ hasText: prompt })).toHaveCount(0);

    releaseResponse();
    await routeSettled;
    await expect(
      page.getByTestId('agent-message-assistant').filter({ hasText: 'delayed response' })
    ).toHaveCount(0);
  });

  test('renders markdown after reasoning with collapsed thinking toggle', async ({ page }) => {
    await page.route('**/api/agent-chat', async (route) => {
      await fulfillAgentStream(route, crypto.randomUUID(), [
        { type: 'reasoning_delta', content: '   ' },
        { type: 'reasoning_delta', content: 'First check the project.' },
        { type: 'tool_call_start', tool: 'list_project_structure', args: '{}' },
        { type: 'tool_call_end' },
        {
          type: 'tool_result',
          tool: 'list_project_structure',
          success: true,
          data: { ok: true },
        },
        { type: 'reasoning_delta', content: 'Summarizing results.' },
        {
          type: 'text_delta',
          content: '**Done**\n\n| Feature | Status |\n| --- | --- |\n| Docs | OK |',
        },
      ]);
    });

    const agent = await openProject(page);
    await agent.send('Show Markdown status');

    const assistant = page.getByTestId('agent-message-assistant');
    await expect(assistant).toHaveCount(1);
    await expect(assistant.locator('strong')).toHaveText('Done');
    await expect(assistant.locator('table')).toContainText('Docs');
    // Completed answers keep a collapsed thinking toggle; reasoning stays hidden until expanded.
    const thinkingToggle = assistant.getByTestId('agent-thinking-toggle');
    await expect(thinkingToggle).toBeVisible();
    await expect(thinkingToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(assistant.getByTestId('agent-thinking-panel')).toHaveCount(0);
    await expect(assistant).not.toContainText('First check the project.');
    await expect(assistant).not.toContainText('Summarizing results');
  });

  test('routes a DOCX chat attachment to analysis intent', async ({ page }) => {
    const docx = await Packer.toBuffer(new Document({
      sections: [{ children: [new Paragraph('Visible DOCX content')] }],
    }));

    await page.route('**/api/agent-chat', async (route) => {
      const body = route.request().postDataJSON() as { message?: string };
      expect(body.message).toContain('[Document attachment]');
      expect(body.message).toContain('[Document intent]\nanalyze');
      expect(body.message).toContain('[User instructions]\nWhat is in this file?');
      expect(body.message).toContain('Visible DOCX content');
      expect(body.message).not.toContain('First call list_project_structure and list_field_types');
      await fulfillAgentStream(route, crypto.randomUUID(), [
        { type: 'text_delta', content: 'The file contains visible DOCX content.' },
      ]);
    });

    const agent = await openProject(page);
    await agent.panel.getByTestId('agent-chat-attachment-input').setInputFiles({
      name: 'visible.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: docx,
    });
    await agent.send('What is in this file?');

    await expect(page.getByTestId('agent-message-assistant')).toContainText(
      'The file contains visible DOCX content.'
    );
  });

  test('sends live document context on every turn without rebinding the conversation', async ({ page }) => {
    const conversationId = crypto.randomUUID();
    const bodies: Array<Record<string, unknown>> = [];
    await page.route('**/api/agent-chat', async (route) => {
      bodies.push(route.request().postDataJSON() as Record<string, unknown>);
      await fulfillAgentStream(route, conversationId, [
        { type: 'text_delta', content: `Reply ${bodies.length}` },
      ]);
    });

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(owner);
    await loginPage.expectLoginSuccess();
    await page.goto(`/${projectId}/doc/${firstDocumentId}`);
    const agent = new AgentPage(page);
    await agent.open();
    await agent.send('First document turn');
    await expect(page.getByTestId('agent-message-assistant')).toContainText('Reply 1');

    expect(bodies[0]).toMatchObject({
      projectId,
      currentDocumentId: firstDocumentId,
      message: 'First document turn',
    });

    // Ant Design Tree does not expose data-node-key; document rows use title=name.
    const secondDocument = page.locator('aside').locator('[title="Agent Current Document Two"]');
    await expect(secondDocument).toBeVisible({ timeout: 20000 });
    await secondDocument.click();
    await expect(page).toHaveURL(`/${projectId}/doc/${secondDocumentId}`);
    await expect(agent.panel).toHaveCount(0);
    expect(bodies).toHaveLength(1);
    await agent.open();
    await agent.send('Second document turn');
    await expect(
      page.getByTestId('agent-message-assistant').filter({ hasText: 'Reply 2' })
    ).toBeVisible();

    expect(bodies[1]).toMatchObject({
      conversationId,
      currentDocumentId: secondDocumentId,
      message: 'Second document turn',
    });
    expect(bodies[1]).not.toHaveProperty('projectId');
    expect(bodies[1]).not.toHaveProperty('currentFolderId');
    expect(bodies[1]).not.toHaveProperty('currentFolderName');
    expect(bodies[1]).not.toHaveProperty('currentLibraryId');
    expect(bodies[1]).not.toHaveProperty('currentLibraryName');
    expect(bodies[1]).not.toHaveProperty('currentSectionName');
  });

  test('keeps current document A while explicitly targeting document B', async ({ page }) => {
    const prompt = 'Read Agent Current Document Two explicitly';
    await page.route('**/api/agent-chat', async (route) => {
      expect(route.request().postDataJSON()).toMatchObject({
        projectId,
        currentDocumentId: firstDocumentId,
        message: prompt,
      });
      await fulfillAgentStream(route, crypto.randomUUID(), [
        {
          type: 'tool_call_start',
          tool: 'read_document',
          args: JSON.stringify({ documentId: secondDocumentId }),
        },
        { type: 'tool_call_end' },
        {
          type: 'tool_result',
          tool: 'read_document',
          success: true,
          displayHint: 'text',
          data: {
            documentId: secondDocumentId,
            name: 'Agent Current Document Two',
            markdown: '# Explicit B',
          },
        },
        { type: 'text_delta', content: 'Read complete.' },
      ]);
    });

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(owner);
    await loginPage.expectLoginSuccess();
    await page.goto(`/${projectId}/doc/${firstDocumentId}`);
    const agent = new AgentPage(page);
    await agent.open();
    await agent.send(prompt);

    await expect(
      page.getByTestId('agent-message-assistant').filter({ hasText: 'Read complete.' })
    ).toBeVisible();
    await expect(page.getByText('read_document · success', { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(`/${projectId}/doc/${firstDocumentId}`);
  });

  test('renders duplicate document candidates and stops the tool', async ({ page }) => {
    await page.route('**/api/agent-chat', async (route) => {
      await fulfillAgentStream(route, crypto.randomUUID(), [
        {
          type: 'tool_call_start',
          tool: 'read_document',
          args: JSON.stringify({ documentName: 'Duplicate Guide' }),
        },
        { type: 'tool_call_end' },
        {
          type: 'tool_result',
          tool: 'read_document',
          success: false,
          error: 'Multiple documents named "Duplicate Guide" were found in this project.',
          data: {
            candidates: [
              { id: firstDocumentId, name: 'Duplicate Guide', folderName: 'Lore' },
              { id: secondDocumentId, name: 'Duplicate Guide', folderName: 'Archive' },
            ],
          },
        },
        { type: 'text_delta', content: 'Please choose the intended document.' },
      ]);
    });

    const agent = await openProject(page);
    await agent.send('Read Duplicate Guide');

    await expect(
      page
        .getByTestId('agent-message-assistant')
        .filter({ hasText: 'Please choose the intended document.' })
    ).toBeVisible();
    await expect(page.getByText('read_document · failure', { exact: true })).toHaveCount(0);
  });

  test('renders an Auto-mode document edit result', async ({ page }) => {
    await page.route('**/api/agent-chat', async (route) => {
      expect(route.request().postDataJSON()).toMatchObject({
        projectId,
        autoExecute: true,
        message: 'Append the approved note',
      });
      await fulfillAgentStream(route, crypto.randomUUID(), [
        {
          type: 'tool_call_start',
          tool: 'propose_document_edit',
          args: JSON.stringify({
            documentId: firstDocumentId,
            operation: { type: 'append', content: 'Approved note' },
          }),
        },
        { type: 'tool_call_end' },
        {
          type: 'tool_result',
          tool: 'propose_document_edit',
          success: true,
          displayHint: 'text',
          data: { documentId: firstDocumentId, token: { epoch: 1, revision: 2 } },
        },
        {
          type: 'cache_invalidated',
          invalidations: [{ type: 'documents', projectId, documentId: firstDocumentId }],
        },
        { type: 'text_delta', content: 'The document edit was applied.' },
      ]);
    });

    const agent = await openProject(page);
    await agent.enableAutoMode();
    await agent.send('Append the approved note');

    await expect(page.getByText('propose_document_edit · success', { exact: true })).toHaveCount(0);
    await expect(
      page
        .getByTestId('agent-message-assistant')
        .filter({ hasText: 'The document edit was applied.' })
    ).toBeVisible();
  });

  test('keeps Auto-mode document deletion behind mandatory confirmation', async ({ page }) => {
    const actionId = crypto.randomUUID();
    await page.route('**/api/agent-chat', async (route) => {
      expect(route.request().postDataJSON()).toMatchObject({
        projectId,
        autoExecute: true,
        message: 'Delete Agent Current Document One',
      });
      await fulfillAgentStream(route, crypto.randomUUID(), [{
        type: 'confirmation_request',
        actionId,
        tool: 'delete_document',
        args: { documentId: firstDocumentId },
        confirmationMode: 'post_preview',
        preview: {
          type: 'document_delete',
          documentId: firstDocumentId,
          projectId,
          name: 'Agent Current Document One',
          folderName: null,
          updatedAt: '2026-07-17T00:00:00.000Z',
        },
      }]);
    });

    const agent = await openProject(page);
    await agent.enableAutoMode();
    await agent.send('Delete Agent Current Document One');

    const confirmation = page.getByTestId('agent-confirmation');
    await expect(confirmation).toContainText('Confirm: Delete document permanently');
    await expect(confirmation).toContainText('Agent Current Document One');
    await expect(confirmation).toContainText('cannot be undone');
  });

  test('approves a confirmation and resumes the turn', async ({ page }) => {
    const actionId = crypto.randomUUID();
    await page.route('**/api/agent-chat', async (route) => {
      await fulfillAgentStream(route, crypto.randomUUID(), [{
        type: 'confirmation_request',
        actionId,
        tool: 'create_asset',
        args: { name: 'E2E asset' },
        confirmationMode: 'pre_execute',
      }]);
    });
    await page.route('**/api/agent-chat/confirm', async (route) => {
      expect(route.request().postDataJSON()).toMatchObject({ actionId, decision: 'approve' });
      await fulfillAgentStream(route, crypto.randomUUID(), [
        { type: 'text_delta', content: 'The asset was created.' },
      ]);
    });

    const agent = await openProject(page);
    await agent.send('Create an asset');
    const confirmation = page.getByTestId('agent-confirmation');
    await expect(confirmation).toContainText('Confirm this change:');
    await expect(confirmation).toContainText('E2E asset');
    await confirmation.getByTestId('agent-confirm').click();

    await expect(confirmation).toContainText('Modification successful!');
    await expect(page.getByTestId('agent-message-assistant')).toContainText(
      'The asset was created.'
    );
  });

  test('rejects a confirmation without applying the write', async ({ page }) => {
    const actionId = crypto.randomUUID();
    let confirmRequests = 0;
    await page.route('**/api/agent-chat', async (route) => {
      await fulfillAgentStream(route, crypto.randomUUID(), [{
        type: 'confirmation_request',
        actionId,
        tool: 'create_asset',
        args: { name: 'Rejected E2E asset' },
        confirmationMode: 'pre_execute',
      }]);
    });
    await page.route('**/api/agent-chat/confirm', async (route) => {
      confirmRequests += 1;
      expect(route.request().postDataJSON()).toMatchObject({ actionId, decision: 'reject' });
      await fulfillAgentStream(route, crypto.randomUUID(), [
        { type: 'text_delta', content: 'The asset creation was cancelled.' },
      ]);
    });

    const agent = await openProject(page);
    await agent.send('Create an asset that I will cancel');
    const confirmation = page.getByTestId('agent-confirmation');
    await expect(confirmation).toContainText('Rejected E2E asset');
    await confirmation.getByTestId('agent-reject').click();

    await expect(confirmation).toContainText('Modification cancelled.');
    await expect(page.getByTestId('agent-message-assistant')).toContainText(
      'The asset creation was cancelled.'
    );
    expect(confirmRequests).toBe(1);
  });

  test('approves an insert-resource-reference confirmation from the agent', async ({ page }) => {
    const actionId = crypto.randomUUID();
    await page.route('**/api/agent-chat', async (route) => {
      await fulfillAgentStream(route, crypto.randomUUID(), [{
        type: 'confirmation_request',
        actionId,
        tool: 'insert_resource_reference',
        args: {
          documentId: firstDocumentId,
          kind: 'table-row',
          fallbackLabel: '2026001571',
        },
        confirmationMode: 'pre_execute',
        preview: {
          type: 'insert_resource_reference',
          documentId: firstDocumentId,
          name: 'Agent Current Document One',
          folderName: null,
          summary: 'Insert table-row reference into the current document',
          kind: 'table-row',
          fallbackLabel: '2026001571',
        },
      }]);
    });
    await page.route('**/api/agent-chat/confirm', async (route) => {
      expect(route.request().postDataJSON()).toMatchObject({ actionId, decision: 'approve' });
      await fulfillAgentStream(route, crypto.randomUUID(), [
        { type: 'text_delta', content: 'The table reference was inserted.' },
      ]);
    });

    const agent = await openProject(page);
    await agent.send('Insert the selected table row into the current document');
    const confirmation = page.getByTestId('agent-confirmation');
    await expect(confirmation).toContainText('Confirm: Insert reference');
    await expect(confirmation).toContainText('Agent Current Document One');
    await expect(confirmation).toContainText('table row: 2026001571');
    await expect(confirmation.getByTestId('agent-confirm')).toHaveText(/Confirm/);
    await expect(confirmation.getByTestId('agent-reject')).toHaveText('Cancel');
    await confirmation.getByTestId('agent-confirm').click();

    await expect(confirmation).toContainText('Approved.');
    await expect(page.getByTestId('agent-message-assistant')).toContainText(
      'The table reference was inserted.'
    );
  });

  test('restores a selected conversation after reload', async ({ page }) => {
    const conversationId = crypto.randomUUID();
    const prompt = 'Remember this conversation';
    const answer = 'This conversation is persisted.';

    await page.route('**/api/agent-chat', async (route) => {
      await fulfillAgentStream(route, conversationId, [{ type: 'text_delta', content: answer }]);
    });
    await page.route(`**/api/agent-chat/conversations/${conversationId}/messages?limit=200`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          messages: [
            { id: crypto.randomUUID(), role: 'user', content: { content: prompt } },
            { id: crypto.randomUUID(), role: 'assistant', content: { content: answer } },
          ],
        }),
      });
    });
    await page.route(`**/api/agent-chat/conversations/${conversationId}/meta`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ meta: { autoExecute: false, scope: { level: 'project' } } }),
      });
    });
    await page.route('**/api/agent-chat/conversations?**', async (route) => {
      expect(new URL(route.request().url()).searchParams.get('workspace')).toBe('studio');
      expect(new URL(route.request().url()).searchParams.get('projectId')).toBe(projectId);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          conversations: [{
            id: conversationId,
            projectId,
            projectName: 'E2E project',
            title: 'Remembered conversation',
            updatedAt: new Date().toISOString(),
          }],
        }),
      });
    });

    const agent = await openProject(page);
    await agent.send(prompt);
    await expect(page.getByTestId('agent-message-assistant')).toContainText(answer);
    await agent.historyButton.click();
    await page.getByTestId(`agent-conversation-${conversationId}`).click();
    await expect(page.getByTestId('agent-message-assistant')).toContainText(answer);

    await page.reload();
    await agent.open();
    await expect(page.getByTestId('agent-message-user')).toContainText(prompt);
    await expect(page.getByTestId('agent-message-assistant')).toContainText(answer);
  });

  test('global Projects list/create/select navigates to a fresh Studio draft and preserves account history', async ({ page }) => {
    const accountConversation = crypto.randomUUID();
    const requests: Array<Record<string, unknown>> = [];
    await page.route('**/api/agent-chat', async (route) => {
      const body = route.request().postDataJSON();
      requests.push(body);
      if (body.workspace === 'projects') {
        expect(body.projectId).toBeFalsy();
        await fulfillAgentStream(route, accountConversation, [
          ...toolEvents('list_projects', { projects: [{ id: projectId, name: 'Selected project' }] }),
          ...toolEvents('create_project', { id: projectId, name: 'Selected project' }),
          { type: 'text_delta', content: 'Account project selection retained.' },
          ...toolEvents('select_project', { projectId }),
          { type: 'navigation_requested', destination: { kind: 'project', projectId } },
        ]);
      } else {
        expect(body).toMatchObject({ workspace: 'studio', projectId });
        expect(body.conversationId).toBeFalsy();
        await fulfillAgentStream(route, crypto.randomUUID(), [
          ...toolEvents('get_project_structure', { libraries: [], documents: [] }),
          { type: 'text_delta', content: 'Studio tools remain available.' },
        ]);
      }
    });
    await page.route('**/api/agent-chat/conversations?**', async (route) => {
      expect(new URL(route.request().url()).searchParams.get('workspace')).toBe('projects');
      await route.fulfill({ json: { conversations: [{ id: accountConversation, projectId: null, workspace: 'projects', title: 'Account selection', updatedAt: new Date().toISOString() }] } });
    });
    await page.route(`**/api/agent-chat/conversations/${accountConversation}/messages?**`, (route) => route.fulfill({ json: { messages: [{ id: 'answer', role: 'assistant', content: { content: 'Account project selection retained.' } }] } }));
    await page.route(`**/api/agent-chat/conversations/${accountConversation}/meta`, (route) => route.fulfill({ json: { meta: { workspace: 'projects', scope: { level: 'global' } } } }));
    const login = new LoginPage(page);
    await login.goto(); await login.login(owner); await login.expectLoginSuccess();
    await expect(page).toHaveURL('/projects');
    const agent = new AgentPage(page);
    await agent.open();
    // The accepted owner membership is real: existing projects must not select
    // the first Studio workspace before an explicit navigation destination.
    await expect(page).toHaveURL('/projects');
    await agent.enableAutoMode();
    await agent.send('List, create and select my project');
    // The existing project root canonicalizes to its Recent page.
    await expect(page).toHaveURL(new RegExp(`/${projectId}/recent$`), { timeout: 30_000 });
    await expect(agent.panel).toHaveCount(0);
    expect(requests).toHaveLength(1);
    await agent.open();
    await expect(page.getByTestId('agent-message-assistant')).toHaveCount(0);
    await agent.send('Show project structure');
    await expect(page.getByTestId('agent-message-assistant')).toContainText('Studio tools remain available.');
    await page.goto('/projects');
    await agent.open(); await agent.historyButton.click();
    await page.getByTestId(`agent-conversation-${accountConversation}`).click();
    await expect(page.getByTestId('agent-message-assistant')).toContainText('Account project selection retained.');
    expect(requests).toHaveLength(2);
  });

  test('Script preserves import/query/Story Graph SSE tool results in its project workspace', async ({ page }) => {
    await page.route('**/api/agent-chat', async (route) => {
      expect(route.request().postDataJSON()).toMatchObject({ workspace: 'script', projectId });
      await fulfillAgentStream(route, crypto.randomUUID(), [
        ...toolEvents('import_script', { imported: 3 }),
        ...toolEvents('query_script_lines', { lines: [] }),
        ...toolEvents('read_story_graph', { nodes: [] }),
        { type: 'text_delta', content: 'Imported 3 lines; query and Story Graph ready.' },
      ]);
    });
    const login = new LoginPage(page);
    await login.goto(); await login.login(owner); await login.expectLoginSuccess();
    await page.goto(`/script-system/${projectId}`);
    const agent = new AgentPage(page); await agent.open();
    await agent.send('Import a script, query lines and read its Story Graph');
    await expect(page.getByTestId('agent-message-assistant')).toContainText('Imported 3 lines; query and Story Graph ready.');
  });

  for (const mobile of [false, true]) {
    test(`global Projects shared shell ${mobile ? '@mobile' : 'desktop'}`, async ({ page }, testInfo) => {
      const login = new LoginPage(page);
      await login.goto(); await login.login(owner); await login.expectLoginSuccess();
      await expect(page).toHaveURL('/projects');
      await captureAssistantShell(page, testInfo, 'projects');
    });
  }

  test('rail assistant sits above collapse and closes on product navigation', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.includes('mobile'), 'The mobile panel covers the rail while open');
    const login = new LoginPage(page);
    await login.goto(); await login.login(owner); await login.expectLoginSuccess();
    await page.goto('/projects');
    const launcher = page.getByTestId('agent-launcher');
    const rail = page.getByRole('navigation', { name: 'Product' });
    await expect(launcher).toHaveCount(1);
    await expect(launcher).toHaveAttribute('aria-pressed', 'false');
    const launcherBox = await launcher.boundingBox();
    const collapseBox = await rail.getByRole('button', { name: 'Collapse navigation' }).boundingBox();
    expect(launcherBox).not.toBeNull();
    expect(collapseBox).not.toBeNull();
    expect(launcherBox!.y + launcherBox!.height).toBeLessThanOrEqual(collapseBox!.y);
    await launcher.click();
    await expect(launcher).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('agent-panel')).toBeVisible();
    await rail.getByRole('button', { name: 'Design' }).click();
    await rail.getByRole('button', { name: 'Map' }).click();
    await expect(page).toHaveURL(/\/create-map/);
    await expect(page.getByTestId('agent-panel')).toHaveCount(0);
    await expect(page.getByTestId('agent-launcher')).toHaveAttribute('aria-pressed', 'false');
  });

  test('rail assistant stays reachable on a short landscape viewport', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    const login = new LoginPage(page);
    await login.goto(); await login.login(owner); await login.expectLoginSuccess();
    await page.goto('/projects');

    const rail = page.getByRole('navigation', { name: 'Product' });
    const launcher = page.getByTestId('agent-launcher');
    const launcherBox = await launcher.boundingBox();
    expect(launcherBox).not.toBeNull();
    expect(launcherBox!.y).toBeGreaterThanOrEqual(0);
    expect(launcherBox!.y + launcherBox!.height).toBeLessThanOrEqual(390);
    await launcher.click();
    await expect(page.getByTestId('agent-panel')).toBeVisible();
    await page.getByTestId('agent-panel').getByRole('button', { name: 'Close Keco Agent' }).click();

    await rail.getByRole('button', { name: 'Design' }).click();
    await rail.getByRole('button', { name: 'System', exact: true }).click();
    await expect(page).toHaveURL(/game-design-systems/);
  });

  for (const route of ['/simulation-system', '/account', '/billing', '/mcp', '/keco-admin', '/keco-101']) {
    test(`excluded workspace ${route} has no assistant launcher`, async ({ page }) => {
      const login = new LoginPage(page);
      await login.goto(); await login.login(owner); await login.expectLoginSuccess();
      await page.goto(route);
      if (route === '/keco-101') await expect(page.getByRole('tablist')).toBeVisible();
      else await expect(page.getByTestId('user-menu')).toBeVisible();
      await expect(page.getByTestId('agent-launcher')).toHaveCount(0);
      await expect(page.getByTestId('agent-panel')).toHaveCount(0);
    });
  }
});
