import type { Locator, Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { gitBackend } from './git-backend.fixture';

const open = async (
  page: Page,
  openFixture: (url: URL, options?: { search?: string }) => Promise<void>,
  search = '',
  options: Parameters<typeof gitBackend>[0] = {},
) => {
  const backend = gitBackend(options);

  await fakeBackend(page, backend.handle);
  await openFixture(new URL('./GitPanel.fixture.tsx', import.meta.url), { search });

  return backend;
};

// Playwright's mouse reads to React Aria as a screen reader's virtual pointer, which starts its
// keyboard drag instead, so the drag goes as the browser's own events.
const drag = async (page: Page, from: Locator, to: Locator) => {
  const data = await page.evaluateHandle(() => new DataTransfer());

  await from.dispatchEvent('dragstart', { dataTransfer: data });
  await to.dispatchEvent('dragenter', { dataTransfer: data });
  await to.dispatchEvent('dragover', { dataTransfer: data });
  await to.dispatchEvent('drop', { dataTransfer: data });
  await from.dispatchEvent('dragend', { dataTransfer: data });
};

const panel = (page: Page) => page.getByRole('complementary', { name: 'Git' });

const actions = (backend: ReturnType<typeof gitBackend>) =>
  backend.requests.filter(({ path }) => path === '/api/git/action').map(({ body }) => body);

test.use({ viewport: { width: 1280, height: 860 } });

test('a file staged from the list moves to Staged without a preview', async ({
  page,
  openFixture,
}) => {
  const backend = await open(page, openFixture);

  await panel(page).getByRole('button', { name: 'As a list' }).click();

  const unstaged = page.getByRole('grid', { name: 'Unstaged files' });

  await unstaged.getByRole('row', { name: /index\.html/ }).hover();
  await unstaged
    .getByRole('row', { name: /index\.html/ })
    .getByRole('button', { name: 'Stage' })
    .click();

  await expect(
    page.getByRole('grid', { name: 'Staged files' }).getByRole('row', { name: /index\.html/ }),
  ).toBeVisible();
  expect(actions(backend)).toEqual([
    { action: { kind: 'stage', selection: { paths: ['index.html'] } }, override: false },
  ]);
  expect(backend.requests.some(({ path }) => path === '/api/git/preview')).toBe(false);
});

test("discarding asks first, saying what it loses, and sends the preview's token", async ({
  page,
  openFixture,
}) => {
  const backend = await open(page, openFixture);

  await panel(page).getByRole('button', { name: 'As a list' }).click();
  await page.getByRole('row', { name: 'index.html' }).hover();
  await page.getByRole('button', { name: 'Discard changes to index.html' }).click();

  const confirm = page.getByRole('alertdialog', { name: 'Confirm' });

  await expect(confirm.getByRole('region', { name: 'It would lose' })).toBeVisible();
  expect(actions(backend)).toEqual([]);
  await confirm.getByRole('button', { name: 'Confirm' }).click();
  await expect(confirm).toBeHidden();
  expect(actions(backend)).toEqual([
    {
      action: { kind: 'discard', selection: { paths: ['index.html'] } },
      confirm: 'confirm-token',
      override: false,
    },
  ]);
});

test('a pull whose branches diverged offers the rebase and merge the server suggests', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await panel(page).getByRole('button', { name: 'More Git actions' }).click();
  await page.getByRole('menuitem', { name: 'Pull' }).click();

  const confirm = page.getByRole('alertdialog', { name: 'Confirm' });

  await expect(confirm.getByText(/have both moved on/)).toBeVisible();
  await expect(confirm.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  await expect(confirm.getByRole('button', { name: 'Rebase onto upstream' })).toBeVisible();
});

test("dragging the branch's pill onto another branch offers what it can do, then previews it", async ({
  page,
  openFixture,
}) => {
  const backend = await open(page, openFixture, '?tab=history');

  const pill = (name: string) =>
    panel(page).locator('.git-pill', { hasText: new RegExp(`^${name}$`) });

  await drag(page, pill('TEST-431-add-greeting-banner'), pill('TEST-433-sign-in-copy'));
  await page.getByRole('button', { name: 'Rebase onto TEST-433-sign-in-copy' }).click();

  const confirm = page.getByRole('alertdialog', { name: 'Confirm' });

  await expect(
    confirm.getByText('Rebase TEST-431-add-greeting-banner (2 commits) onto TEST-433-sign-in-copy'),
  ).toBeVisible();
  await expect(confirm.getByRole('region', { name: 'It would stop on' })).toContainText(
    'src/greeting.ts',
  );
  expect(backend.requests.find(({ path }) => path === '/api/git/preview')?.body).toEqual({
    kind: 'rebase',
    onto: 'TEST-433-sign-in-copy',
  });
});

test('j and k move through the history, and Enter opens a commit in its tab', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?vim&tab=history');

  const rows = panel(page).locator('.git-graph-row');

  await rows.first().click();
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect(rows.nth(2)).toBeFocused();
  await page.keyboard.press('k');
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened.at(-1)))
    .toMatch(/^\/git\/commit\/6663ff8/);
  await expect(page.getByRole('region', { name: /^Commit 6663ff8/ })).toBeVisible();
});
