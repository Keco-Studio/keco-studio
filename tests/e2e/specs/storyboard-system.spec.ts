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
  olderStoryboardId: string;
  newestStoryboardId: string;
  standaloneStoryboardId: string;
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

  const membership = await admin.from('script_workspace_documents').insert({
    project_id: input.projectId,
    document_id: document.id,
    imported_by: input.ownerId,
  });
  if (membership.error) throw membership.error;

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

  const labels = ['Label', 'Type', 'Name', 'Content', 'Option0', 'Option0_Next'] as const;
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
    { asset_id: assetId(0), field_id: fieldId(1), value_json: '0' },
    { asset_id: assetId(0), field_id: fieldId(2), value_json: 'Guide' },
    { asset_id: assetId(0), field_id: fieldId(3), value_json: 'Welcome to the city.' },
    { asset_id: assetId(0), field_id: fieldId(4), value_json: 'Continue' },
    { asset_id: assetId(0), field_id: fieldId(5), value_json: 'Jump Ending' },
    { asset_id: assetId(1), field_id: fieldId(0), value_json: 'Ending' },
    { asset_id: assetId(1), field_id: fieldId(1), value_json: '0' },
    { asset_id: assetId(1), field_id: fieldId(2), value_json: 'Hero' },
    { asset_id: assetId(1), field_id: fieldId(3), value_json: 'I am ready.' },
  ]);
  if (valuesError) throw valuesError;

  return {
    libraryId: library.id as string,
    libraryName,
    firstAssetId: assetId(0),
    contentFieldId: fieldId(3),
  };
}

function linkedContent(name: string, libraryId: string, firstAssetId: string) {
  return {
    version: 1 as const,
    name,
    directorNotes: '',
    dialogue: [
      { sourceRowId: firstAssetId, speaker: 'Guide', text: 'Welcome to the city.' },
    ],
    characters: [
      { id: 'guide', name: 'Guide', appearance: 'Blue coat' },
      { id: 'hero', name: 'Hero', appearance: 'Red scarf' },
    ],
    shots: [
      {
        id: 'shot-opening',
        sourceRowId: firstAssetId,
        scene: 'Opening square',
        speaker: 'Guide',
        dialogue: 'Welcome to the city.',
        durationSeconds: 3,
        cameraMovement: 'static' as const,
        effects: [],
        visibleCharacterIds: ['guide'],
        branches: [{ choiceText: 'Continue', targetShotId: 'shot-ending' }],
      },
      {
        id: 'shot-ending',
        sourceRowId: null,
        scene: 'City gate',
        speaker: 'Hero',
        dialogue: 'I am ready.',
        durationSeconds: 3,
        cameraMovement: 'static' as const,
        effects: [],
        visibleCharacterIds: ['hero'],
        branches: [],
      },
    ],
    source: {
      libraryId,
      dialogueVersion: 'e2e-dialogue-v1',
      flowVersion: 'e2e-flow-v1',
      fingerprint: 'e2e-storyboard-fingerprint',
    },
  };
}

test.describe('Storyboard inside the unified Script workspace', () => {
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

    const olderName = `${script.libraryName} older board`;
    const newestName = `${script.libraryName} newest board`;
    const older = await admin.from('storyboards').insert({
      project_id: projectId,
      folder_id: folder.id,
      name: olderName,
      source_script_library_id: script.libraryId,
      source_version: 'e2e-flow-v1',
      source_fingerprint: 'e2e-storyboard-fingerprint',
      content: linkedContent(olderName, script.libraryId, script.firstAssetId),
      created_by: owner.id,
      updated_at: new Date(Date.now() - 60_000).toISOString(),
    }).select('id').single();
    if (older.error || !older.data) throw older.error ?? new Error('Could not seed older board');
    const newest = await admin.from('storyboards').insert({
      project_id: projectId,
      folder_id: folder.id,
      name: newestName,
      source_script_library_id: script.libraryId,
      source_version: 'e2e-flow-v1',
      source_fingerprint: 'e2e-storyboard-fingerprint',
      content: linkedContent(newestName, script.libraryId, script.firstAssetId),
      created_by: owner.id,
      updated_at: new Date().toISOString(),
    }).select('id').single();
    if (newest.error || !newest.data) throw newest.error ?? new Error('Could not seed newest board');

    const standaloneName = 'Unlinked legacy Storyboard';
    const standalone = await admin.from('storyboards').insert({
      project_id: projectId,
      folder_id: folder.id,
      name: standaloneName,
      source_script_library_id: null,
      source_version: null,
      source_fingerprint: null,
      content: {
        version: 1,
        name: standaloneName,
        directorNotes: '',
        dialogue: [],
        characters: [],
        shots: [],
        source: null,
      },
      created_by: owner.id,
    }).select('id').single();
    if (standalone.error || !standalone.data) {
      throw standalone.error ?? new Error('Could not seed unlinked board');
    }

    fixture = {
      owner,
      projectId,
      folderId: folder.id,
      ...script,
      olderStoryboardId: older.data.id as string,
      newestStoryboardId: newest.data.id as string,
      standaloneStoryboardId: standalone.data.id as string,
    };
  });

  test.afterAll(async () => {
    if (!fixture) return;
    await removeProjectFixture(admin, fixture.projectId).catch(() => undefined);
    await deleteTemporaryUser(admin, fixture.owner).catch(() => undefined);
  });

  test('redirects a linked legacy URL and selects the newest duplicate without deleting history', async ({ page }) => {
    await page.route('**/api/script-plot-titles', (route) => route.fulfill({ json: { titles: {} } }));
    await loginAs(page, fixture.owner);
    await page.goto(
      `/storyboard-system/${fixture.projectId}/${fixture.olderStoryboardId}`,
      { waitUntil: 'domcontentloaded' },
    );

    await page.waitForURL(
      `/script-system/${fixture.projectId}/script/${fixture.libraryId}?view=board`,
      { timeout: 45_000 },
    );
    await expect(page.getByRole('heading', {
      name: `${fixture.libraryName} newest board`,
    })).toBeVisible();

    const duplicates = await admin.from('storyboards').select('id', { count: 'exact' })
      .eq('project_id', fixture.projectId)
      .eq('source_script_library_id', fixture.libraryId);
    expect(duplicates.error).toBeNull();
    expect(duplicates.count).toBe(2);
    expect(duplicates.data?.map((row) => row.id)).toEqual(expect.arrayContaining([
      fixture.olderStoryboardId,
      fixture.newestStoryboardId,
    ]));
  });

  test('keeps Script edits out of Storyboard until an explicit confirmed update', async ({ page }) => {
    await page.route('**/api/script-plot-titles', (route) => route.fulfill({ json: { titles: {} } }));
    await loginAs(page, fixture.owner);
    await page.goto(
      `/script-system/${fixture.projectId}/script/${fixture.libraryId}?view=board`,
      { waitUntil: 'domcontentloaded' },
    );
    const stage = page.getByRole('region', { name: 'Storyboard stage', exact: true });
    await expect(stage.getByText('Welcome to the city.')).toBeVisible();

    const update = await admin.from('library_asset_values')
      .update({ value_json: 'Welcome back to the city.' })
      .eq('asset_id', fixture.firstAssetId)
      .eq('field_id', fixture.contentFieldId);
    if (update.error) throw update.error;

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(stage.getByText('Welcome to the city.')).toBeVisible();
    await expect(stage.getByText('Welcome back to the city.')).toHaveCount(0);

    await page.getByRole('button', { name: 'Update from Script' }).click();
    const confirmation = page.getByRole('dialog', { name: 'Confirm Storyboard update' });
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole('button', { name: 'Cancel' }).click();
    await expect(stage.getByText('Welcome to the city.')).toBeVisible();

    await page.getByRole('button', { name: 'Update from Script' }).click();
    await confirmation.getByRole('button', { name: 'Update Storyboard' }).click();
    await expect(page.getByText('Storyboard updated from the saved Script.')).toBeVisible();
    await expect(stage.getByText('Welcome back to the city.')).toBeVisible();
  });

  test('reports an autosave conflict and restores the browser recovery draft after reload', async ({ page }) => {
    await page.route('**/api/script-plot-titles', (route) => route.fulfill({ json: { titles: {} } }));
    await loginAs(page, fixture.owner);
    await page.goto(
      `/script-system/${fixture.projectId}/script/${fixture.libraryId}?view=board`,
      { waitUntil: 'domcontentloaded' },
    );
    const scene = page.getByRole('complementary', { name: 'Shot properties' })
      .getByLabel('Scene / backdrop');
    await expect(scene).toBeVisible();

    const currentResponse = await page.request.get(`/api/storyboards/${fixture.newestStoryboardId}`);
    expect(currentResponse.status()).toBe(200);
    const current = (await currentResponse.json()).storyboard;
    const externalResponse = await page.request.patch(`/api/storyboards/${fixture.newestStoryboardId}`, {
      data: {
        revision: current.revision,
        content: { ...current.content, directorNotes: 'Saved by another browser.' },
      },
    });
    expect(externalResponse.status()).toBe(200);

    await scene.fill('Local conflict recovery stage');
    await expect(page.getByText(/changed elsewhere.*recovery draft is preserved/i)).toBeVisible({
      timeout: 15_000,
    });

    await page.reload({ waitUntil: 'domcontentloaded' });
    const recovery = page.getByRole('alert').filter({
      hasText: 'A newer browser recovery draft is available.',
    });
    await expect(recovery).toBeVisible();
    await recovery.getByRole('button', { name: 'Restore draft' }).click();
    await expect(page.getByRole('complementary', { name: 'Shot properties' })
      .getByLabel('Scene / backdrop')).toHaveValue('Local conflict recovery stage');
    await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 15_000 });
  });

  test('shows recovery guidance when a legacy Storyboard no longer has a source Script', async ({ page }) => {
    await loginAs(page, fixture.owner);
    await page.goto(
      `/storyboard-system/${fixture.projectId}/${fixture.standaloneStoryboardId}`,
      { waitUntil: 'domcontentloaded' },
    );

    await expect(page.getByRole('heading', { name: 'Storyboard needs its source Script' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open Script workspace' })).toHaveAttribute(
      'href',
      `/script-system/${fixture.projectId}`,
    );
  });
});
