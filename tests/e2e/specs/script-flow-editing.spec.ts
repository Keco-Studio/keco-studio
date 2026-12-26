import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { buildProjectFixture, teardownProjectFixture, TEST_PASSWORD, type ProjectFixture } from '../../unit/database/helpers/rlsTestClient';
import { LoginPage } from '../pages/login.page';
import { waitForSupabaseAuthStorage } from '../utils/auth-storage';

test.describe('Script flow tree on local Supabase', () => {
  let fx: ProjectFixture;
  test.beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname)) throw new Error('Local database required');
    fx = await buildProjectFixture();
    const document = await fx.svc.from('documents').insert({ project_id: fx.projectId, name: 'Flow test source', created_by: fx.owner.id,
      content: [
        'Opening', 'Hero: Middle branch', 'Guide: Nested branch', 'Ending',
      ].map((text) => `<BlockAnchor id="${randomUUID()}" />${text}`).join('\n\n') }).select('id').single();
    expect(document.error).toBeNull();
    expect((await fx.svc.from('script_workspace_documents').insert({ project_id: fx.projectId, document_id: document.data.id, imported_by: fx.owner.id })).error).toBeNull();
    expect((await fx.svc.from('libraries').update({ source_document_id: document.data.id, document_export_type: 'script' }).eq('id', fx.libraryId)).error).toBeNull();
    const fields = [
      'Label',
      'Type',
      'Name',
      'Content',
      'Commands',
      'Option0',
      'Option0_Next',
      'Option1',
      'Option1_Next',
    ];
    const schema = await fx.svc.from('library_field_definitions').insert(fields.map((label, i) => ({
      library_id: fx.libraryId,
      section: 'Script',
      section_id: `${fx.libraryId}:Script`,
      label,
      description: null,
      data_type: 'string',
      formula_expression: null,
      required: false,
      order_index: i,
      enum_options: null,
      reference_libraries: null,
    }))).select('id,label');
    expect(schema.error).toBeNull();
    const rows = [
      ['Start', '4', '', 'Opening', '', 'Take the bridge', 'Jump Branch', 'Wait here', 'Jump Merge'],
      ['Branch', '2', 'Hero', 'Middle branch', '', 'Continue inward', 'Jump Nested', '', ''],
      ['Nested', '1', 'Guide', 'Nested branch', 'Jump Merge', '', '', '', ''],
      ['Merge', '4', '', 'Ending', 'End', '', '', '', ''],
    ];
    for (const [index, values] of rows.entries()) {
      const row = await fx.svc.from('library_assets').insert({ library_id: fx.libraryId, name: '', row_index: index }).select('id').single();
      expect(row.error).toBeNull();
      expect((await fx.svc.from('library_asset_values').insert(values.map((value, i) => ({ asset_id: row.data.id, field_id: schema.data!.find(f => f.label === fields[i])!.id, value_json: value })))).error).toBeNull();
    }
  });
  test.afterAll(async () => { if (fx) await teardownProjectFixture(fx); });
  test('loads the persisted Script tree and preserves text', async ({ page }) => {
    test.setTimeout(240000);
    await page.route('**/api/script-plot-titles', route => route.fulfill({ json: { titles: {} } }));
    const login = new LoginPage(page);
    await login.goto(); await login.login({ email: fx.owner.email, password: TEST_PASSWORD });
    await waitForSupabaseAuthStorage(page);
    await page.goto(`/script-system/${fx.projectId}/script/${fx.libraryId}?view=flow`);
    const branchStructure = page.getByRole('complementary', { name: 'Branch Structure' });
    await expect(branchStructure).toBeVisible();
    await expect(branchStructure.locator('[data-flow-node-id]')).toHaveCount(4);
    await expect(branchStructure.locator('svg title').filter({ hasText: 'Take the bridge' })).toHaveText('Take the bridge');
    const endpoint = `/api/script-flow/${fx.projectId}/${fx.libraryId}`;
    const loaded = await page.request.get(endpoint);
    expect(loaded.status()).toBe(200);
    const persisted = await loaded.json();
    expect(persisted.rows[0].values.Content).toBe('Opening');
    expect(persisted.rows[0].values.Option0).toBe('Take the bridge');
    expect(persisted.rows[0].values.Option1_Next).toContain('Merge');
    expect(persisted.rows[1].values.Option0_Next).toContain('Nested');
    expect(persisted.rows[2].values.Commands).toContain('Merge');
    expect(persisted.rows[3].values.Commands).toContain('End');
    expect(persisted.diagnostics).toEqual([]);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('complementary', { name: 'Branch Structure' })
      .locator('[data-flow-node-id]')).toHaveCount(4);
  });
});
