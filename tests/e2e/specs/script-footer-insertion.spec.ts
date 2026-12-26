import { expect, test } from '@playwright/test';
import { LoginPage } from '../pages/login.page';
import {
  createProjectFixture,
  createTemporaryUser,
  deleteTemporaryUser,
  getE2EAdminClient,
  removeProjectFixture,
} from '../utils/supabase-admin';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const hasLocalAdmin = Boolean(supabaseUrl && process.env.SUPABASE_SERVICE_ROLE_KEY
  && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(supabaseUrl).hostname));

test('footer add menu opens focused drafts and persists completed dialogue', async ({ page }) => {
  test.skip(!hasLocalAdmin, 'Requires local Supabase service-role fixtures');
  test.setTimeout(180_000);
  const admin = getE2EAdminClient();
  const owner = await createTemporaryUser(admin, 'script-footer');
  let projectId = '';
  try {
    projectId = await createProjectFixture(admin, owner.id, { addOwnerMembership: true });
    await page.route('**/api/script-plot-titles', (route) => route.fulfill({ json: { titles: {} } }));
    const login = new LoginPage(page);
    await login.goto();
    await login.login(owner);
    await login.expectLoginSuccess();
    await page.goto(`/script-system/${projectId}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'New Script' }).click();
    const dialog = page.getByRole('dialog', { name: 'New Script' });
    await dialog.getByRole('tab', { name: 'Import' }).click();
    await dialog.getByLabel('Script name').fill('Footer interaction acceptance');
    await dialog.getByLabel('Paste script text').fill([
      '**Harbor**',
      'Guide: Wait for the ferry.',
      'Hero: I will wait here.',
    ].join('\n'));
    await dialog.getByRole('button', { name: 'Convert and create' }).click();
    await page.waitForURL(new RegExp(`/script-system/${projectId}/script/[0-9a-f-]+$`), { timeout: 120_000 });
    const libraryId = new URL(page.url()).pathname.split('/').at(-1)!;
    const dialogue = page.getByRole('region', { name: 'Dialogue', exact: true });
    await expect(dialogue.getByText('I will wait here.')).toBeVisible();
    const before = await admin.from('library_assets').select('id', { count: 'exact', head: true }).eq('library_id', libraryId);
    expect(before.error).toBeNull();

    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      for (const kind of ['Dialogue', 'Narration', 'Choice', 'Scene']) {
        await dialogue.getByRole('button', { name: 'Add block' }).click();
        await dialogue.getByRole('menuitem', { name: kind, exact: true }).click();
        const draft = dialogue.getByRole('textbox', { name: `New ${kind.toLowerCase()} below conversation` });
        await expect(draft).toBeVisible();
        await expect(draft).toBeFocused();
        await expect(draft).toHaveValue(kind === 'Choice' ? 'Option A' : '');
        await draft.press('Escape');
        await expect(draft).toHaveCount(0);
        await expect(dialogue.getByLabel('Write the next line')).toBeFocused();
      }
    }
    const after = await admin.from('library_assets').select('id', { count: 'exact', head: true }).eq('library_id', libraryId);
    expect(after.error).toBeNull();
    expect(after.count).toBe(before.count);

    await dialogue.getByRole('button', { name: 'Add block' }).click();
    await dialogue.getByRole('menuitem', { name: 'Dialogue', exact: true }).click();
    const draft = dialogue.getByRole('textbox', { name: 'New dialogue below conversation' });
    await draft.fill('A saved line from the footer menu.');
    await draft.press('Enter');
    await expect(draft).toHaveCount(0);
    await expect(dialogue.getByText('A saved line from the footer menu.')).toBeVisible();
    await page.reload();
    await expect(page.getByText('A saved line from the footer menu.', { exact: true })).toBeVisible();
  } finally {
    if (projectId) await removeProjectFixture(admin, projectId);
    await deleteTemporaryUser(admin, owner);
  }
});
