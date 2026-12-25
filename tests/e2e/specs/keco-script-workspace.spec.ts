import { expect, test, type Page } from '@playwright/test';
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

/**
 * Keco Script workspace E2E smoke (seeded path).
 *
 * Prefer this over Generate conversation — LLM/import generate is flaky in CI.
 * Seeds: Studio document → script_workspace_documents membership → document-derived
 * script library (Label/Name/Content + Option0_Next) → open split VN + branch structure.
 *
 * Run:
 *   npx playwright test tests/e2e/specs/keco-script-workspace.spec.ts
 *
 * Requires NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (see .env.local)
 * and migration `script_workspace_documents` applied on the target DB.
 */

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const hasE2EAdmin =
  Boolean(supabaseUrl) &&
  Boolean(serviceRoleKey) &&
  !supabaseUrl!.includes('example.supabase.co') &&
  !/dummy/i.test(serviceRoleKey ?? '');

const DOCUMENT_MARKDOWN = '# Script smoke\n\nGuide: Welcome.\nHero: Ready.\n';
const LIBRARY_NAME_PREFIX = 'Script workspace smoke';

type SmokeFixture = {
  projectId: string;
  documentId: string;
  libraryId: string;
  libraryName: string;
  owner: TemporaryUser;
};

async function createDocumentFixture(
  admin: SupabaseClient,
  projectId: string,
  ownerId: string,
  name: string
): Promise<string> {
  const { data, error } = await admin
    .from('documents')
    .insert({
      project_id: projectId,
      folder_id: null,
      name,
      content: DOCUMENT_MARKDOWN,
      created_by: ownerId,
    })
    .select('id')
    .single();
  if (error || !data) throw error ?? new Error('Failed to create document fixture');
  return data.id as string;
}

async function seedWorkspaceMembership(
  admin: SupabaseClient,
  projectId: string,
  documentId: string,
  importedBy: string
): Promise<void> {
  const { error } = await admin.from('script_workspace_documents').insert({
    project_id: projectId,
    document_id: documentId,
    imported_by: importedBy,
  });
  if (error) throw error;
}

async function seedScriptDerivedLibrary(
  admin: SupabaseClient,
  input: {
    projectId: string;
    documentId: string;
    libraryName: string;
  }
): Promise<string> {
  const { data: library, error: libraryError } = await admin
    .from('libraries')
    .insert({
      project_id: input.projectId,
      folder_id: null,
      name: input.libraryName,
      description: 'Keco Script E2E seeded derived script',
      source_document_id: input.documentId,
      document_export_type: 'script',
    })
    .select('id')
    .single();
  if (libraryError || !library) {
    throw libraryError ?? new Error('Failed to create derived script library');
  }

  const fieldLabels = [
    'Label',
    'Name',
    'Content',
    'Option0',
    'Option0_Next',
    'Type',
  ] as const;

  const { data: fields, error: fieldsError } = await admin
    .from('library_field_definitions')
    .insert(
      fieldLabels.map((label, orderIndex) => ({
        library_id: library.id,
        section_id: `${library.id}:Script`,
        section: 'Script',
        label,
        description: null,
        data_type: 'string',
        formula_expression: null,
        required: false,
        order_index: orderIndex,
        enum_options: null,
        reference_libraries: null,
      }))
    )
    .select('id, order_index');
  if (fieldsError || !fields) {
    throw fieldsError ?? new Error('Failed to create script field definitions');
  }

  const { data: assets, error: assetsError } = await admin
    .from('library_assets')
    .insert([
      { library_id: library.id, name: 'Start', row_index: 0 },
      { library_id: library.id, name: 'End', row_index: 1 },
    ])
    .select('id, row_index');
  if (assetsError || !assets) {
    throw assetsError ?? new Error('Failed to create script asset rows');
  }

  const fieldId = (orderIndex: number) =>
    fields.find((field) => field.order_index === orderIndex)!.id;
  const assetId = (rowIndex: number) =>
    assets.find((asset) => asset.row_index === rowIndex)!.id;

  const { error: valuesError } = await admin.from('library_asset_values').insert([
    { asset_id: assetId(0), field_id: fieldId(0), value_json: 'Start' },
    { asset_id: assetId(0), field_id: fieldId(1), value_json: 'Guide' },
    { asset_id: assetId(0), field_id: fieldId(2), value_json: 'Welcome to the city.' },
    { asset_id: assetId(0), field_id: fieldId(3), value_json: 'Continue' },
    { asset_id: assetId(0), field_id: fieldId(4), value_json: 'Jump End' },
    { asset_id: assetId(0), field_id: fieldId(5), value_json: '1' },
    { asset_id: assetId(1), field_id: fieldId(0), value_json: 'End' },
    { asset_id: assetId(1), field_id: fieldId(1), value_json: 'Hero' },
    { asset_id: assetId(1), field_id: fieldId(2), value_json: 'I am ready.' },
    { asset_id: assetId(1), field_id: fieldId(5), value_json: '2' },
  ]);
  if (valuesError) throw valuesError;

  return library.id as string;
}

async function loginAs(page: Page, user: TemporaryUser): Promise<void> {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(user);
  await loginPage.expectLoginSuccess();
}

test.describe('Keco Script workspace smoke (seeded)', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });
  test.skip(
    !hasE2EAdmin,
    'Requires NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY for DB fixtures'
  );

  let admin: SupabaseClient;
  let fixture: SmokeFixture;
  let ownerResource: TemporaryUser | undefined;
  let projectResourceId: string | undefined;

  test.beforeAll(async () => {
    admin = getE2EAdminClient();

    // Probe Task 2 migration before spending fixture setup time.
    const probe = await admin.from('script_workspace_documents').select('project_id').limit(1);
    if (probe.error) {
      throw new Error(
        `script_workspace_documents unavailable (${probe.error.message}). ` +
          'Apply supabase/migrations/20260731200000_script_workspace_documents.sql before running this smoke.'
      );
    }

    const owner = await createTemporaryUser(admin, 'script-workspace-smoke');
    ownerResource = owner;
    const projectId = await createProjectFixture(admin, owner.id, {
      addOwnerMembership: true,
    });
    projectResourceId = projectId;

    const documentId = await createDocumentFixture(
      admin,
      projectId,
      owner.id,
      `Smoke doc ${crypto.randomUUID().slice(0, 6)}`
    );
    await seedWorkspaceMembership(admin, projectId, documentId, owner.id);

    const libraryName = `${LIBRARY_NAME_PREFIX} ${crypto.randomUUID().slice(0, 6)}`;
    const libraryId = await seedScriptDerivedLibrary(admin, {
      projectId,
      documentId,
      libraryName,
    });

    fixture = { projectId, documentId, libraryId, libraryName, owner };
  });

  test.afterAll(async () => {
    if (projectResourceId) {
      try {
        await removeProjectFixture(admin, projectResourceId);
      } catch {
        // best-effort cleanup
      }
    }
    if (ownerResource) {
      try {
        await deleteTemporaryUser(admin, ownerResource);
      } catch {
        // best-effort cleanup
      }
    }
  });

  test('Import Documentation page shows Select form', async ({ page }) => {
    await loginAs(page, fixture.owner);
    await page.goto(`/script-system/${fixture.projectId}`, {
      waitUntil: 'domcontentloaded',
    });

    await expect(page.getByRole('heading', { name: 'Import Documentation' })).toBeVisible({
      timeout: 45_000,
    });
    await expect(page.getByRole('region', { name: 'Select form' })).toBeVisible();
    await expect(page.getByText('Select form', { exact: true })).toBeVisible();
  });

  test('creation dialog exposes every mode and preserves import source after a failed conversion', async ({
    page,
  }) => {
    await loginAs(page, fixture.owner);
    await page.goto(`/script-system/${fixture.projectId}`, {
      waitUntil: 'domcontentloaded',
    });

    await page.getByRole('button', { name: 'New Script' }).click();
    const dialog = page.getByRole('dialog', { name: 'New Script' });
    await expect(dialog.getByRole('tab')).toHaveCount(4);
    expect(await dialog.getByRole('tab').allTextContents()).toEqual([
      'Blank',
      'Template',
      'Agent',
      'Import',
    ]);

    const source = 'Guide: Keep this exact source after the failed conversion.';
    await dialog.getByRole('tab', { name: 'Import' }).click();
    await dialog.getByLabel('Paste script text').fill(source);
    await dialog.getByLabel('Script name').fill('Preserved failed import');
    await page.route(`**/api/script-workspace/${fixture.projectId}/create`, (route) => route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Acceptance conversion failure' }),
    }));
    await dialog.getByRole('button', { name: 'Convert and create' }).click();

    await expect(dialog.getByRole('alert')).toHaveText('Acceptance conversion failure');
    await expect(dialog.getByLabel('Paste script text')).toHaveValue(source);
    await expect(dialog.getByLabel('Script name')).toHaveValue('Preserved failed import');
  });

  test('seeded script route shows Dialogue, saved Flow, and library title', async ({
    page,
  }) => {
    await loginAs(page, fixture.owner);
    await page.goto(
      `/script-system/${fixture.projectId}/script/${fixture.libraryId}`,
      { waitUntil: 'domcontentloaded' }
    );

    // Library title lives in the Script sidebar tree (split view no longer renders an h1).
    await expect(
      page.locator('aside').locator(`[title="${fixture.libraryName}"]`)
    ).toBeVisible({ timeout: 45_000 });
    const dialogue = page.getByRole('region', { name: 'Dialogue', exact: true });
    await expect(dialogue.getByText('Welcome to the city.')).toBeVisible();
    await page.getByRole('button', { name: 'Flow Chart', exact: true }).click();
    await expect(page.getByRole('complementary', { name: 'Branch Structure' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Branch Structure', level: 2 })).toBeVisible();
    await expect(page.locator('[data-flow-node-id]')).not.toHaveCount(0);
    await page.getByRole('button', { name: 'Dialogue', exact: true }).click();
    await expect(dialogue.getByText('Welcome to the city.')).toBeVisible();
  });
});
