import type { Page } from '@playwright/test';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

// The conversation's one panel on the right: Details, Changes and History as tabs, opened and
// closed by the toolbar's details and Git buttons, at one width it keeps.

const open = async (page: Page, openFixture: OpenFixture, search = '') => {
  await fakeBackend(page, () => undefined);
  await openFixture(new URL('./ConversationLoad.fixture.tsx', import.meta.url), { search });
  await page.evaluate('window.release()');
  await expect(page.locator('.composer .cm-content')).toBeVisible();
};

const panel = (page: Page) => page.locator('.run-panel');

const tab = (page: Page, name: string) => panel(page).getByRole('tab', { name, exact: true });

const details = (page: Page) => page.getByRole('button', { name: /run details$/ });

// The toolbar folds Git into More when the conversation is narrow, as it is beside the panel here.
const pressGit = async (page: Page) => {
  const button = page.getByRole('button', { name: 'Git', exact: true });

  if (await button.isVisible()) return button.click();

  await page.getByRole('button', { name: 'More conversation actions' }).click();
  await page.getByRole('menuitem', { name: 'Git' }).click();
};

test.use({ viewport: { width: 1600, height: 900 } });

test('the details and Git buttons open one panel on their tab, and close it when it shows that tab', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);

  await expect(panel(page)).toHaveCount(1);
  await expect(tab(page, 'Details')).toHaveAttribute('aria-selected', 'true');

  await pressGit(page);
  await expect(panel(page)).toHaveCount(1);
  await expect(tab(page, 'Changes')).toHaveAttribute('aria-selected', 'true');
  await expect(details(page)).toHaveAttribute('aria-pressed', 'false');

  await pressGit(page);
  await expect(panel(page)).toHaveCount(0);

  await details(page).click();
  await expect(panel(page)).toHaveCount(1);
  await expect(tab(page, 'Details')).toHaveAttribute('aria-selected', 'true');

  await details(page).click();
  await expect(panel(page)).toHaveCount(0);
});

test('the panel keeps its width and its last tab through a reload', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await pressGit(page);
  await tab(page, 'History').click();

  const divider = page.locator('.sidebar-resize[data-side="details"]');
  const column = page.locator('.desktop-run-details');

  const [before, box] = await Promise.all([
    column.evaluate((element) => element.getBoundingClientRect().width),
    divider.boundingBox(),
  ]);

  if (!box) throw new Error("The panel's divider isn't showing.");

  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 120, box.y + 200, { steps: 6 });
  await page.mouse.up();

  const after = await column.evaluate((element) => element.getBoundingClientRect().width);

  expect(after).toBeGreaterThan(before + 100);

  await page.reload();
  await page.evaluate('window.release()');
  await expect(tab(page, 'History')).toHaveAttribute('aria-selected', 'true');
  await expect
    .poll(() => column.evaluate((element) => element.getBoundingClientRect().width))
    .toBe(after);
});

// Leader keys come from normal mode, away from the message box.
const leave = async (page: Page) => {
  await page.locator('.timeline').click({ position: { x: 20, y: 20 } });
  await page.keyboard.press('Escape');
};

test('Space g g shows the panel on Changes, or moves it there from Details; remapped, only its new keys do', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?vim&keys');
  await details(page).click();
  await expect(panel(page)).toHaveCount(0);

  await leave(page);
  await page.keyboard.type(' gg');
  await expect(tab(page, 'Changes')).toHaveAttribute('aria-selected', 'true');

  await tab(page, 'Details').click();
  await leave(page);
  await page.keyboard.type(' gg');
  await expect(panel(page)).toHaveCount(1);
  await expect(tab(page, 'Changes')).toHaveAttribute('aria-selected', 'true');

  // Details' button moves the open panel to its tab.
  await details(page).click();
  await expect(tab(page, 'Details')).toHaveAttribute('aria-selected', 'true');
  await page.evaluate(`window.remap({ 'leader.diff': ['Space y g'] })`);
  await leave(page);
  await page.keyboard.type(' gg');
  await expect(tab(page, 'Details')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.type(' yg');
  await expect(tab(page, 'Changes')).toHaveAttribute('aria-selected', 'true');
});

test('Mod+G toggles Git in the panel, and remapped, only its new keys do', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?keys');
  await leave(page);
  await page.keyboard.press('ControlOrMeta+g');
  await expect(tab(page, 'Changes')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ControlOrMeta+g');
  await expect(panel(page)).toHaveCount(0);

  await page.evaluate(`window.remap({ 'app.diff': ['Mod+j'] })`);
  await page.keyboard.press('ControlOrMeta+g');
  await expect(panel(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+j');
  await expect(tab(page, 'Changes')).toHaveAttribute('aria-selected', 'true');
});
