import { expect, test } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { LoginPage } from '../pages/login.page';
import {
  createProjectFixture,
  createTemporaryUser,
  deleteTemporaryUser,
  getE2EAdminClient,
  removeProjectFixture,
  type TemporaryUser,
} from '../utils/supabase-admin';

const localSupabase = (() => {
  try {
    return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)
      && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').hostname);
  } catch {
    return false;
  }
})();

test.describe('Script expression persistence', () => {
  test.setTimeout(180_000);
  test.skip(!localSupabase, 'Requires the configured local Supabase service-role environment');
  let admin: SupabaseClient;
  let owner: TemporaryUser;
  let projectId = '';

  test.beforeAll(async () => {
    admin = getE2EAdminClient();
    owner = await createTemporaryUser(admin, 'script-expression');
    projectId = await createProjectFixture(admin, owner.id, { addOwnerMembership: true });
  });

  test.afterAll(async () => {
    if (projectId) await removeProjectFixture(admin, projectId);
    if (owner) await deleteTemporaryUser(admin, owner);
  });

  test('imports explicit expressions as editable actions rather than spoken text', async ({ page }) => {
    await page.route('**/api/script-plot-titles', (route) => route.fulfill({ json: { titles: {} } }));
    const login = new LoginPage(page);
    await login.goto();
    await login.login(owner);
    await login.expectLoginSuccess();
    const created = await page.request.post(`/api/script-workspace/${projectId}/create`, {
      data: {
        mode: 'import', projectId, name: 'Imported expression regression',
        sourceText: [
          'Lin（Smiles）：11111', 'Rain（Laughs）：Hello',
          'O1: Start a conversation (jump O1)', 'O2: Watch silently (jump O2)',
          'O1 branch [O1 | Start a conversation]', 'Lin: Let me walk you home.',
          'O2 branch [O2 | Watch silently]', 'Rain: Let us wait for the rain to stop.',
        ].join('\n'),
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { libraryId } = await created.json() as { libraryId: string };
    await page.goto(`/script-system/${projectId}/script/${libraryId}`);
    const region = page.getByRole('region', { name: 'Dialogue', exact: true });
    await expect(region.getByText('11111', { exact: true })).toBeVisible();
    await expect(region.getByText('Smiles', { exact: true })).toBeVisible();
    await expect(region.getByText('Hello', { exact: true })).toBeVisible();
    await region.getByRole('button', { name: 'Action or expression for Rain dialogue' }).click();
    const expression = page.getByRole('textbox', { name: 'Action or expression', exact: true });
    await expect(expression).toHaveValue('Laughs');
    await expression.fill('Waves');
    const saved = page.waitForResponse((response) => response.url().endsWith('/api/script-dialogue-sync'));
    await page.getByRole('button', { name: 'Save action', exact: true }).click();
    expect((await saved).status()).toBe(200);
    await page.reload();
    await expect(region.getByText('Waves', { exact: true })).toBeVisible();
    await expect(region.getByText('Hello', { exact: true })).toBeVisible();
    await expect(region.getByRole('textbox', { name: 'Edit option Start a conversation', exact: true })).toHaveValue('Start a conversation');
    await expect(region.getByRole('textbox', { name: 'Edit option Watch silently', exact: true })).toHaveValue('Watch silently');
  });

  test('edits a folded imported expression, preserves choices, and survives undo, redo and reload', async ({ page }) => {
    await page.route('**/api/script-plot-titles', (route) => route.fulfill({ json: { titles: {} } }));
    const login = new LoginPage(page);
    await login.goto();
    await login.login(owner);
    await login.expectLoginSuccess();
    const created = await page.request.post(`/api/script-workspace/${projectId}/create`, {
      data: { mode: 'template', projectId, name: 'Expression regression', templateId: 'branching-quest' },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { documentId, libraryId } = await created.json() as { documentId: string; libraryId: string };
    const { data: fields, error: fieldsError } = await admin.from('library_field_definitions')
      .select('id,label').eq('library_id', libraryId);
    if (fieldsError) throw fieldsError;
    const contentId = fields!.find((field) => field.label === 'Content')!.id;
    const nameId = fields!.find((field) => field.label === 'Name')!.id;
    const typeId = fields!.find((field) => field.label === 'Type')!.id;
    const { data: named, error: namedError } = await admin.from('library_asset_values')
      .select('asset_id').eq('field_id', nameId).eq('value_json', JSON.stringify('Quest giver'));
    if (namedError) throw namedError;
    const speechId = named![0].asset_id;
    const { data: speech, error: speechError } = await admin.from('library_asset_values')
      .select('value_json').eq('asset_id', speechId).eq('field_id', contentId).single();
    if (speechError) throw speechError;
    const dialogue = String(speech!.value_json);
    const { data: document, error: documentError } = await admin.from('documents')
      .select('collab_epoch,collab_revision').eq('id', documentId).single();
    if (documentError) throw documentError;
    const initialized = await page.request.post('/api/script-dialogue-sync', {
      data: {
        projectId, libraryId, documentId, synchronizeOriginScript: true,
        expected: { epoch: document!.collab_epoch, revision: document!.collab_revision },
        command: {
          type: 'edit', role: 'action', blockId: speechId,
          previousText: '', previousDialogue: dialogue, nextText: 'Smiles', speaker: 'Quest giver', dialogue,
        },
      },
    });
    expect(initialized.status(), await initialized.text()).toBe(200);
    const { data: namedRows, error: namedRowsError } = await admin.from('library_asset_values')
      .select('asset_id').eq('field_id', nameId).eq('value_json', JSON.stringify('Quest giver'));
    if (namedRowsError) throw namedRowsError;
    const { data: action, error: actionError } = await admin.from('library_asset_values')
      .select('asset_id').eq('field_id', typeId).eq('value_json', JSON.stringify('3'))
      .in('asset_id', namedRows!.map((row) => row.asset_id)).single();
    if (actionError) throw actionError;
    for (const [assetId, value] of [[action!.asset_id, ''], [speechId, `Smiles\n${dialogue}`]]) {
      const { error } = await admin.from('library_asset_values').update({ value_json: value })
        .eq('asset_id', assetId).eq('field_id', contentId);
      if (error) throw error;
    }
    const optionIds = fields!.filter((field) => field.label.startsWith('Option')).map((field) => field.id);
    const readOptions = async () => {
      const { data, error } = await admin.from('library_asset_values').select('field_id,value_json')
        .eq('asset_id', speechId).in('field_id', optionIds).order('field_id');
      if (error) throw error;
      return data;
    };
    const optionsBefore = await readOptions();
    expect(optionsBefore!.length).toBeGreaterThan(0);
    await page.goto(`/script-system/${projectId}/script/${libraryId}`);
    const region = page.getByRole('region', { name: 'Dialogue', exact: true });
    await region.getByRole('button', { name: 'Action or expression for Quest giver dialogue' }).click();
    await page.getByRole('textbox', { name: 'Action or expression', exact: true }).fill('Waves');
    const saveResponse = page.waitForResponse((response) => response.url().endsWith('/api/script-dialogue-sync'));
    await page.getByRole('button', { name: 'Save action', exact: true }).click();
    expect((await saveResponse).status()).toBe(200);
    await expect(page.getByRole('textbox', { name: 'Action or expression', exact: true })).toBeHidden();
    await expect(region.getByText('Waves', { exact: true })).toBeVisible();
    await expect(region.getByText(dialogue, { exact: true })).toBeVisible();
    for (const [button, expression] of [['Undo', 'Smiles'], ['Redo', 'Waves']]) {
      const response = page.waitForResponse((candidate) => candidate.url().endsWith('/api/script-dialogue-sync'));
      await region.getByRole('button', { name: button, exact: true }).click();
      expect((await response).status()).toBe(200);
      await expect(region.getByText(expression, { exact: true })).toBeVisible();
    }
    await page.reload();
    await expect(region.getByText('Waves', { exact: true })).toBeVisible();
    await expect(region.getByText(dialogue, { exact: true })).toBeVisible();
    await expect(region.getByText('Smiles', { exact: true })).toHaveCount(0);
    expect(await readOptions()).toEqual(optionsBefore);
    const { data: saved, error: savedError } = await admin.from('documents').select('content').eq('id', documentId).single();
    if (savedError) throw savedError;
    expect(saved!.content).toContain('Quest giver(Waves): Could you do me a favor?');
    expect(saved!.content).not.toContain('Smiles');
  });
});
