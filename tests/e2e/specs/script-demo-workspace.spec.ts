import { Buffer } from 'node:buffer';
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

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const hasLocalE2EAdmin = (() => {
  if (!supabaseUrl || !serviceRoleKey) return false;
  try {
    return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(supabaseUrl).hostname);
  } catch {
    return false;
  }
})();

const SCRIPT_SOURCE = [
  '**Character - Guide**',
  '*An older guide in a blue oilskin coat.*',
  '**Character - Hero**',
  '*A young courier wearing a red scarf.*',
  '**Rainy pier**',
  '*Rain taps against the lantern glass.*',
  'Guide: Choose a way across the harbor.',
  'O1: Ask about the lantern (jump O1)',
  'O2: Leave quietly (jump O2)',
  'O1 branch [O1 | Ask about the lantern]',
  'Hero: The light can guide us.',
  'O1A: Lift the lantern (jump O1A)',
  'O1B: Keep it covered (jump O1B)',
  'O1A branch [O1A | Lift the lantern]',
  'Hero: The channel is clear.',
  '(Jump Oend)',
  'O1B branch [O1B | Keep it covered]',
  'Guide: We can wait for the fog.',
  '(Jump Oend)',
  'O2 branch [O2 | Leave quietly]',
  'Guide: The last ferry is departing.',
  '(Jump Oend)',
  'Oend merge [Oend | Departure]',
  '*The boat leaves the rainy pier.*',
].join('\n');

const PORTRAIT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+X8o3WQAAAABJRU5ErkJggg==',
  'base64',
);

async function loginAs(page: Page, owner: TemporaryUser) {
  const login = new LoginPage(page);
  await login.goto();
  await login.login(owner);
  await login.expectLoginSuccess();
}

test.describe('unified Script workspace acceptance', () => {
  test.describe.configure({ mode: 'serial', timeout: 240_000 });
  test.skip(!hasLocalE2EAdmin, 'Requires the configured local Supabase service-role environment');

  let admin: SupabaseClient;
  let owner: TemporaryUser;
  let projectId = '';
  let libraryId = '';
  let storyboardId = '';

  test.beforeAll(async () => {
    admin = getE2EAdminClient();
    owner = await createTemporaryUser(admin, 'script-demo-workspace');
    projectId = await createProjectFixture(admin, owner.id, { addOwnerMembership: true });
  });

  test.afterAll(async () => {
    if (projectId) await removeProjectFixture(admin, projectId).catch(() => undefined);
    if (owner) await deleteTemporaryUser(admin, owner).catch(() => undefined);
  });

  test('creates and edits a Script, opens its saved Flow, and creates one persistent Storyboard', async ({ page }) => {
    await page.route('**/api/script-plot-titles', (route) => route.fulfill({ json: { titles: {} } }));
    await loginAs(page, owner);
    await page.goto(`/script-system/${projectId}`, { waitUntil: 'domcontentloaded' });

    await page.getByRole('button', { name: 'New Script' }).click();
    const createDialog = page.getByRole('dialog', { name: 'New Script' });
    await expect(createDialog).toBeVisible();
    await createDialog.getByRole('tab', { name: 'Import' }).click();
    await createDialog.getByLabel('Paste script text').fill(SCRIPT_SOURCE);
    await createDialog.getByLabel('Script name').fill('Rainy harbor acceptance');
    await createDialog.getByRole('button', { name: 'Convert and create' }).click();

    await page.waitForURL(new RegExp(`/script-system/${projectId}/script/[0-9a-f-]+$`), {
      timeout: 180_000,
    });
    libraryId = new URL(page.url()).pathname.split('/').at(-1) ?? '';
    expect(libraryId).toMatch(/^[0-9a-f-]{36}$/);

    const dialogue = page.getByRole('region', { name: 'Dialogue' });
    await expect(dialogue).toBeVisible();
    await expect(dialogue.getByText('Choose a way across the harbor.')).toBeVisible();

    for (const [triggerName, menuName] of [
      ['More actions for Guide dialogue', 'Guide dialogue row menu'],
      ['Insert below Guide dialogue', 'Insert below Guide dialogue'],
    ]) {
      const trigger = dialogue.getByRole('button', { name: triggerName, exact: true }).first();
      await trigger.click();
      const menu = dialogue.getByRole('menu', { name: menuName, exact: true });
      await expect(menu).toBeVisible();
      if (triggerName.startsWith('Insert')) {
        await expect(trigger).toHaveCSS('width', '22px');
        await expect(menu).toHaveCSS('width', '160px');
        await expect(menu.locator('svg')).toHaveCount(4);
      }
      await expect.poll(() => menu.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return Array.from(element.children).every((child) => {
          const item = child.getBoundingClientRect();
          return item.top >= bounds.top && item.bottom <= bounds.bottom;
        });
      })).toBe(true);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(trigger).toBeFocused();
    }

    await dialogue.getByRole('button', { name: 'Insert below Guide dialogue', exact: true }).first().click();
    await page.getByRole('menuitem', { name: 'Dialogue', exact: true }).click();
    const inlineDraft = dialogue.getByRole('textbox', { name: 'New dialogue below Guide dialogue' });
    await expect(inlineDraft).toBeFocused();
    expect(await inlineDraft.evaluate((element) => element.closest('section')?.previousElementSibling?.textContent))
      .toContain('Choose a way across the harbor.');
    await expect(page.getByRole('dialog', { name: 'Insert below Guide dialogue' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(inlineDraft).toBeHidden();

    const rowsBeforeCharacter = await admin
      .from('library_assets')
      .select('id', { count: 'exact', head: true })
      .eq('library_id', libraryId);
    expect(rowsBeforeCharacter.error).toBeNull();
    await page.getByRole('button', { name: 'Add or select character' }).click();
    const characterDialog = page.getByRole('dialog', { name: 'Add character' });
    await expect(characterDialog).toBeVisible();
    await expect(characterDialog.getByRole('tab', { name: 'Create' })).toHaveAttribute('aria-selected', 'true');
    await characterDialog.getByRole('button', { name: 'Appearance 1', exact: true }).click();
    await expect(characterDialog.getByRole('button', { name: 'Appearance 1', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await characterDialog.getByRole('checkbox', { name: 'Generate portrait automatically' }).uncheck();
    await characterDialog.getByLabel('Name').fill('Sol');
    await characterDialog.getByRole('button', { name: 'Position Right' }).click();
    await characterDialog.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByRole('button', { name: 'Cast character Sol' })).toBeVisible();
    await expect.poll(async () => {
      const result = await admin
        .from('script_character_profiles')
        .select('name,staging')
        .eq('script_library_id', libraryId)
        .eq('name', 'Sol');
      return result.data;
    }).toEqual([{ name: 'Sol', staging: 'right' }]);
    const rowsAfterCharacter = await admin
      .from('library_assets')
      .select('id', { count: 'exact', head: true })
      .eq('library_id', libraryId);
    expect(rowsAfterCharacter.count).toBe(rowsBeforeCharacter.count);

    const composer = page.getByLabel('Write the next line');
    await page.getByRole('button', { name: 'Add block' }).click();
    await page.getByRole('menuitem', { name: 'Dialogue' }).click();
    const dialogueDraft = dialogue.getByRole('textbox', { name: 'New dialogue below conversation' });
    await expect(dialogueDraft).toBeFocused();
    await expect(dialogueDraft).toHaveValue('');
    await dialogueDraft.press('Escape');
    await expect(composer).toBeFocused();
    await composer.fill('A new dialogue line added in production.');
    await composer.press('Enter');
    await expect(dialogue.getByText('A new dialogue line added in production.')).toBeVisible();

    await page.getByRole('button', { name: 'Add block' }).click();
    await page.getByRole('menuitem', { name: 'Narration' }).click();
    const narrationDraft = dialogue.getByRole('textbox', { name: 'New narration below conversation' });
    await expect(narrationDraft).toBeFocused();
    await narrationDraft.fill('A production narration row follows.');
    await narrationDraft.press('Enter');
    await expect(dialogue.getByText('A production narration row follows.')).toBeVisible();

    await page.getByRole('button', { name: 'Add block' }).click();
    await page.getByRole('menuitem', { name: 'Choice' }).click();
    const choiceDraft = dialogue.getByRole('textbox', { name: 'New choice below conversation' });
    await expect(choiceDraft).toBeFocused();
    const branchDraft = dialogue.getByRole('region', { name: 'New choice row' });
    await expect(branchDraft.locator('[data-choice-option-card="true"]')).toHaveCount(2);
    await expect(branchDraft.getByRole('textbox', { name: 'New choice option 2' })).toHaveValue('Option B');
    await choiceDraft.fill('Inspect the mooring rope');
    await choiceDraft.press('Enter');
    await expect(page.getByRole('textbox', { name: 'Edit option Inspect the mooring rope' })).toHaveValue('Inspect the mooring rope');
    await expect(page.getByRole('textbox', { name: 'Edit option Option B', exact: true })).toHaveValue('Option B');

    await page.getByRole('button', { name: 'Add block' }).click();
    await page.getByRole('menuitem', { name: 'Scene' }).click();
    const sceneDraft = dialogue.getByRole('textbox', { name: 'New scene below conversation' });
    await expect(sceneDraft).toBeFocused();
    await sceneDraft.fill('AcceptanceNight');
    await sceneDraft.press('Enter');
    await expect(page.getByRole('region', { name: 'Scene AcceptanceNight' })).toBeVisible();

    await page.getByRole('button', { name: 'Flow Chart', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Flow Chart' })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Branch Structure' })).toBeVisible();
    await expect.poll(() => page.locator('[data-flow-node-id]').count()).toBeGreaterThan(4);

    const flowResponse = await page.request.get(`/api/script-flow/${projectId}/${libraryId}`);
    expect(flowResponse.status()).toBe(200);
    const flow = await flowResponse.json() as {
      rows: Array<{ values: Record<string, string> }>;
      diagnostics: unknown[];
    };
    const savedFlow = JSON.stringify(flow.rows.map((row) => row.values));
    expect(savedFlow).toContain('Ask about the lantern');
    expect(savedFlow).toContain('Lift the lantern');
    expect(flow.rows.find((row) => row.values.Label === 'Oend')?.values.Content)
      .toBe('The boat leaves the rainy pier.');
    expect(flow.diagnostics).toEqual([]);

    let storyboardCreates = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/storyboards') {
        storyboardCreates += 1;
      }
    });
    await page.getByRole('button', { name: 'Storyboard', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Storyboard stage' })).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole('heading', { name: 'Rainy harbor acceptance board' })).toBeVisible();

    const initialBoards = await admin
      .from('storyboards')
      .select('id', { count: 'exact' })
      .eq('project_id', projectId)
      .eq('source_script_library_id', libraryId);
    expect(initialBoards.error).toBeNull();
    expect(initialBoards.count).toBe(1);
    storyboardId = initialBoards.data?.[0]?.id as string;

    await page.getByRole('button', { name: 'Choose speaker' }).click();
    await page.getByRole('button', { name: 'Edit profile' }).first().click();
    const profile = page.getByRole('dialog', { name: /Guide profile|Hero profile/ });
    await expect(profile).toBeVisible();
    await profile.getByLabel('Upload portrait').setInputFiles({
      name: 'acceptance-portrait.png',
      mimeType: 'image/png',
      buffer: PORTRAIT_PNG,
    });
    await expect(page.getByText('Portrait uploaded.', { exact: true })).toBeVisible({ timeout: 30_000 });
    await profile.getByRole('button', { name: 'Close character profile' }).click();

    const properties = page.getByRole('complementary', { name: 'Shot properties' });
    await properties.getByLabel('Scene / backdrop').fill('Acceptance rehearsal stage');
    await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Play Storyboard' }).click();
    await expect(page.getByRole('button', { name: 'Pause Storyboard' })).toBeVisible();
    await page.getByRole('button', { name: 'Pause Storyboard' }).click();

    await page.getByRole('button', { name: 'Flow Chart', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Flow Chart', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Storyboard', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Storyboard stage' })).toBeVisible();
    expect(storyboardCreates).toBe(1);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('region', { name: 'Storyboard stage' })).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole('complementary', { name: 'Shot properties' })
      .getByLabel('Scene / backdrop')).toHaveValue('Acceptance rehearsal stage');
    await page.getByRole('button', { name: 'Choose speaker' }).click();
    await expect(page.getByRole('img', { name: /reference/ }).first()).toBeAttached();

    const persistedBoard = await admin.from('storyboards').select('content').eq('id', storyboardId).single();
    expect(persistedBoard.error).toBeNull();
    const persistedContent = persistedBoard.data?.content as {
      characters: Array<{ reference?: { path: string } }>;
      shots: Array<{ scene: string }>;
    };
    expect(persistedContent.characters.some((character) => Boolean(character.reference?.path))).toBe(true);
    expect(persistedContent.shots[0].scene).toBe('Acceptance rehearsal stage');
  });

  test('supports keyboard focus, reduced motion, and the 390 px Storyboard drawer and shot strip @mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/script-plot-titles', (route) => route.fulfill({ json: { titles: {} } }));
    await loginAs(page, owner);
    const created = await page.request.post(`/api/script-workspace/${projectId}/create`, {
      data: { mode: 'import', projectId, name: 'Mobile harbor acceptance', sourceText: SCRIPT_SOURCE },
    });
    expect(created.ok()).toBe(true);
    const { libraryId: mobileLibraryId } = await created.json() as { libraryId: string };
    expect(mobileLibraryId).toMatch(/^[0-9a-f-]{36}$/);
    await page.goto(`/script-system/${projectId}/script/${mobileLibraryId}`, {
      waitUntil: 'domcontentloaded',
    });

    const dialogueTab = page.getByRole('button', { name: 'Dialogue', exact: true });
    const flowTab = page.getByRole('button', { name: 'Flow Chart', exact: true });
    const storyboardTab = page.getByRole('button', { name: 'Storyboard', exact: true });
    await dialogueTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(flowTab).toBeFocused();
    expect(await flowTab.evaluate((element) => element.matches(':focus-visible'))).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: 'Flow Chart' })).toBeVisible();

    let focusedNode = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await page.keyboard.press('Tab');
      focusedNode = await page.evaluate(() => document.activeElement?.hasAttribute('data-flow-node-id') ?? false);
      if (focusedNode) break;
    }
    expect(focusedNode).toBe(true);
    await page.keyboard.press('Enter');

    await flowTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(storyboardTab).toBeFocused();
    await page.keyboard.press('Space');
    const stage = page.getByRole('region', { name: 'Storyboard stage' });
    await expect(stage).toBeVisible({ timeout: 45_000 });

    const animatedLayers = stage.locator('[style*="animation-name"]');
    expect(await animatedLayers.count()).toBeGreaterThan(0);
    expect(await animatedLayers.evaluateAll((elements) => elements.every((element) => {
      const style = (element as HTMLElement).style;
      return style.animationName === 'none' && (!style.animationDuration || style.animationDuration === '0s');
    }))).toBe(true);

    const shots = page.getByRole('list', { name: 'Storyboard shots' });
    await expect(shots.getByRole('button', { name: 'Shot 2' })).toBeVisible();
    await shots.getByRole('button', { name: 'Shot 2' }).focus();
    await page.keyboard.press('Enter');
    await expect(shots.getByRole('button', { name: 'Shot 2' })).toHaveAttribute('aria-current', 'true');

    const overflow = await shots.evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      before: element.scrollLeft,
    }));
    expect(overflow.scrollWidth).toBeGreaterThan(overflow.clientWidth);
    await shots.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
    expect(await shots.evaluate((element) => element.scrollLeft)).toBeGreaterThan(overflow.before);

    const propertiesButton = page.getByRole('button', { name: 'Open shot properties' });
    await propertiesButton.focus();
    await page.keyboard.press('Enter');
    const drawer = page.getByRole('dialog', { name: 'Shot properties' });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Close shot properties' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(propertiesButton).toBeFocused();
  });
});
