import { expect, test, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { LoginPage } from '../pages/login.page';
import {
  createFolderFixture,
  createProjectFixture,
  createTemporaryUser,
  deleteTemporaryUser,
  getE2EAdminClient,
  removeProjectFixture,
  type TemporaryUser,
} from '../utils/supabase-admin';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const hasE2EAdmin = Boolean(supabaseUrl && serviceRoleKey)
  && !supabaseUrl!.includes('example.supabase.co')
  && !/dummy/i.test(serviceRoleKey ?? '');

type Fixture = {
  owner: TemporaryUser;
  projectId: string;
  folderId: string;
  libraryId: string;
  libraryName: string;
  firstAssetId: string;
  contentFieldId: string;
};

async function loginAs(page: Page, user: TemporaryUser) {
  const login = new LoginPage(page);
  await login.goto();
  await login.login(user);
  await login.expectLoginSuccess();
}

async function seedSavedScript(
  admin: SupabaseClient,
  input: { projectId: string; folderId: string; ownerId: string },
) {
  const documentName = `Storyboard source ${crypto.randomUUID().slice(0, 6)}`;
  const { data: document, error: documentError } = await admin.from('documents').insert({
    project_id: input.projectId,
    folder_id: input.folderId,
    name: documentName,
    content: '# Opening\n\nGuide: Welcome to the city.\nHero: I am ready.',
    created_by: input.ownerId,
  }).select('id').single();
  if (documentError || !document) throw documentError ?? new Error('Could not seed source document');

  const libraryName = `Saved Script ${crypto.randomUUID().slice(0, 6)}`;
  const { data: library, error: libraryError } = await admin.from('libraries').insert({
    project_id: input.projectId,
    folder_id: input.folderId,
    name: libraryName,
    description: 'Storyboard E2E saved Script',
    source_document_id: document.id,
    document_export_type: 'script',
  }).select('id').single();
  if (libraryError || !library) throw libraryError ?? new Error('Could not seed Script');

  const labels = ['Label', 'Name', 'Content', 'Option0', 'Option0_Next'] as const;
  const { data: fields, error: fieldsError } = await admin.from('library_field_definitions').insert(
    labels.map((label, orderIndex) => ({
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
    })),
  ).select('id, order_index');
  if (fieldsError || !fields) throw fieldsError ?? new Error('Could not seed Script fields');

  const { data: assets, error: assetsError } = await admin.from('library_assets').insert([
    { library_id: library.id, name: 'Opening', row_index: 0 },
    { library_id: library.id, name: 'Ending', row_index: 1 },
  ]).select('id, row_index');
  if (assetsError || !assets) throw assetsError ?? new Error('Could not seed Script rows');
  const fieldId = (index: number) => fields.find((field) => field.order_index === index)!.id as string;
  const assetId = (index: number) => assets.find((asset) => asset.row_index === index)!.id as string;
  const { error: valuesError } = await admin.from('library_asset_values').insert([
    { asset_id: assetId(0), field_id: fieldId(0), value_json: 'Opening' },
    { asset_id: assetId(0), field_id: fieldId(1), value_json: 'Guide' },
    { asset_id: assetId(0), field_id: fieldId(2), value_json: 'Welcome to the city.' },
    { asset_id: assetId(0), field_id: fieldId(3), value_json: 'Continue' },
    { asset_id: assetId(0), field_id: fieldId(4), value_json: 'Ending' },
    { asset_id: assetId(1), field_id: fieldId(0), value_json: 'Ending' },
    { asset_id: assetId(1), field_id: fieldId(1), value_json: 'Hero' },
    { asset_id: assetId(1), field_id: fieldId(2), value_json: 'I am ready.' },
  ]);
  if (valuesError) throw valuesError;

  return {
    libraryId: library.id as string,
    libraryName,
    firstAssetId: assetId(0),
    contentFieldId: fieldId(2),
  };
}

test.describe('independent Storyboard workspace', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });
  test.skip(!hasE2EAdmin, 'Requires a real local Supabase service-role environment');

  let admin: SupabaseClient;
  let fixture: Fixture;

  test.beforeAll(async () => {
    admin = getE2EAdminClient();
    const probe = await admin.from('storyboards').select('id').limit(1);
    if (probe.error) throw new Error(`Storyboard migration is unavailable: ${probe.error.message}`);
    const owner = await createTemporaryUser(admin, 'storyboard-system');
    const projectId = await createProjectFixture(admin, owner.id, { addOwnerMembership: true });
    const folder = await createFolderFixture(admin, projectId, 'Storyboard scenes');
    const script = await seedSavedScript(admin, {
      projectId,
      folderId: folder.id,
      ownerId: owner.id,
    });
    fixture = { owner, projectId, folderId: folder.id, ...script };
  });

  test.afterAll(async () => {
    if (!fixture) return;
    await removeProjectFixture(admin, fixture.projectId).catch(() => undefined);
    await deleteTemporaryUser(admin, fixture.owner).catch(() => undefined);
  });

  test('creates, imports, edits, previews, updates, reloads, and exports a Storyboard', async ({ page }) => {
    await loginAs(page, fixture.owner);
    await page.goto(`/storyboard-system/${fixture.projectId}`, { waitUntil: 'domcontentloaded' });

    await page.getByRole('button', { name: 'New storyboard' }).click();
    await page.getByLabel('Storyboard name').fill('Opening board');
    await page.getByLabel('Storyboard folder').selectOption(fixture.folderId);
    await page.getByRole('button', { name: 'Create storyboard' }).click();
    await expect(page.getByRole('heading', { name: 'Opening board' })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(3);

    await page.getByRole('button', { name: 'Choose Script source' }).click();
    await page.getByLabel('Saved Script').selectOption({ label: fixture.libraryName });
    await page.getByRole('button', { name: 'Import saved Script' }).click();
    await expect(page.getByRole('dialog', { name: 'Confirm Storyboard update' })).toBeVisible();
    await page.getByRole('button', { name: 'Update Storyboard' }).click();
    await expect(page.getByText('Welcome to the city.')).toBeVisible();

    await page.getByRole('tab', { name: 'Shot Script' }).click();
    await page.getByRole('textbox', { name: 'Scene', exact: true }).fill('Rainy station');
    await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 15_000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('tab', { name: 'Shot Script' }).click();
    await expect(page.getByRole('textbox', { name: 'Scene', exact: true })).toHaveValue('Rainy station');

    await page.getByRole('button', { name: 'Full preview' }).click();
    const player = page.frameLocator('iframe[title="Playable Storyboard"]');
    await expect(player.getByText('Welcome to the city.')).toBeVisible();
    await expect(player.getByRole('button', { name: 'Continue' })).toBeVisible({ timeout: 10_000 });
    await player.getByRole('button', { name: 'Continue' }).click();
    await expect(player.getByText('I am ready.')).toBeVisible();
    await page.getByRole('button', { name: 'Close preview' }).click();

    const { error: updateError } = await admin.from('library_asset_values')
      .update({ value_json: 'Welcome back to the city.' })
      .eq('asset_id', fixture.firstAssetId)
      .eq('field_id', fixture.contentFieldId);
    if (updateError) throw updateError;

    await page.getByRole('button', { name: 'Choose Script source' }).click();
    await page.getByRole('button', { name: 'Update from Script' }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('tab', { name: 'Dialogue' }).click();
    await expect(page.getByText('Welcome to the city.')).toBeVisible();

    await page.getByRole('button', { name: 'Choose Script source' }).click();
    await page.getByRole('button', { name: 'Update from Script' }).click();
    await page.getByRole('button', { name: 'Update Storyboard' }).click();
    await expect(page.getByText('Welcome back to the city.')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export HTML' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('Opening board.html');
  });
});
