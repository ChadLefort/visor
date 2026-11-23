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

// A mouse drag, pressed off the middle: React Aria takes a press dead in the middle of an element
// for a screen reader's, and starts its keyboard drag instead.
const drag = async (page: Page, from: Locator, to: Locator) => {
  const [start, end] = await Promise.all([from.boundingBox(), to.boundingBox()]);

  if (!start || !end) throw new Error('What to drag isn’t showing.');

  await page.mouse.move(start.x + 12, start.y + 5);
  await page.mouse.down();
  await page.mouse.move(end.x + 12, end.y + 5, { steps: 4 });
  await page.mouse.up();
};

const previewed = (backend: ReturnType<typeof gitBackend>) =>
  backend.requests.filter(({ path }) => path === '/api/git/preview').map(({ body }) => body);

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

  const pill = (name: string) => panel(page).locator(`.git-pill[title="${name}"]`);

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

test('in a Vim scope view, as in Code, j and k still move through the history', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?vim&scope&tab=history');

  const rows = panel(page).locator('.git-graph-row');

  await rows.first().focus();
  await page.keyboard.press('j');
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('k');
  await expect(rows.first()).toBeFocused();
});

test("the tree's row menu stages a file, and a folder's menu its whole folder", async ({
  page,
  openFixture,
}) => {
  const backend = await open(page, openFixture);
  const row = (path: string) => page.locator(`[data-item-path="${path}"]`);

  await row('Unstaged/index.html').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Stage' }).click();
  await expect(row('Staged/index.html')).toBeVisible();
  await row('Staged/').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Unstage' }).click();
  await expect.poll(() => actions(backend).length).toBe(2);
  expect(actions(backend)).toEqual([
    { action: { kind: 'stage', selection: { paths: ['index.html'] } }, override: false },
    {
      action: { kind: 'unstage', selection: { paths: ['src/banner.ts', 'index.html'] } },
      override: false,
    },
  ]);
});

// The ⋯ a hovered row shows opens the same menu as a right-click, by the button.
const rowMenu = async (page: Page, path: string) => {
  await page.locator(`[data-item-path="${path}"]`).hover();
  await page.locator('[data-type="context-menu-trigger"]').click();

  const items = page.getByRole('menu', { name: 'Actions' }).getByRole('menuitem');

  await expect(items.first()).toBeVisible();

  const names = await items.allInnerTexts();

  await page.keyboard.press('Escape');

  return names.map((name) => name.trim());
};

test("a row's ⋯ opens its menu: stage actions in the working tree, only open and copy in a comparison", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  // A whole side has no one path to copy.
  expect(await rowMenu(page, 'Unstaged/')).toEqual(['Stage', 'Discard changes']);
  expect(await rowMenu(page, 'Unstaged/index.html')).toEqual([
    'Open diff',
    'Copy path',
    'Stage',
    'Discard changes',
  ]);

  await open(page, openFixture, '?panel=scope');
  // The comparison's files start at the repository's folders, not under its name.
  await expect(page.locator('[data-item-path="src/"]')).toBeVisible();
  expect(await rowMenu(page, 'src/')).toEqual(['Copy path']);
  expect(await rowMenu(page, 'index.html')).toEqual(['Open diff', 'Copy path']);
});

test('a rebase that ran offers Undo, which asks the server to undo it', async ({
  page,
  openFixture,
}) => {
  const backend = await open(page, openFixture);

  await panel(page).getByRole('button', { name: 'More Git actions' }).click();
  await page.getByRole('menuitem', { name: 'Rebase onto main' }).click();
  await page
    .getByRole('alertdialog', { name: 'Confirm' })
    .getByRole('button', { name: 'Confirm' })
    .click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect
    .poll(() => backend.requests.find(({ path }) => path === '/api/git/undo')?.body)
    .toEqual({ id: 'undo-1', override: false });
});

test('a merge stopped on conflicts waits for them, and Visor can be asked to resolve them', async ({
  page,
  openFixture,
}) => {
  const backend = await open(page, openFixture, '', { stopped: true });
  const conflicts = panel(page).getByRole('region', { name: 'Conflicts' });

  await expect(conflicts.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await conflicts.getByRole('button', { name: 'Ask Visor to resolve' }).click();
  await expect
    .poll(() => backend.requests.find(({ path }) => path === '/api/git/ask')?.body)
    .toEqual({ intent: 'resolve' });
  // A Code folder has no conversation of its own, so the one Visor was asked in opens.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened.at(-1)))
    .toBe('chat:TEST-431');
});

test('a commit dropped on a branch previews cherry-picking it, and a branch on a remote branch a push', async ({
  page,
  openFixture,
}) => {
  const backend = await open(page, openFixture, '?tab=history');

  const pill = (name: string) => panel(page).locator(`.git-pill[title="${name}"]`);

  await drag(
    page,
    panel(page).getByText('TEST-431: Add the banner styles'),
    pill('TEST-433-sign-in-copy'),
  );
  await expect.poll(() => previewed(backend).length).toBe(1);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await drag(
    page,
    pill('TEST-431-add-greeting-banner'),
    pill('origin/TEST-431-add-greeting-banner'),
  );
  await expect.poll(() => previewed(backend).length).toBe(2);
  expect(previewed(backend)).toEqual([
    {
      kind: 'cherry-pick',
      commits: [expect.stringMatching(/^53e65e9/)],
      onto: 'TEST-433-sign-in-copy',
    },
    { kind: 'push', branch: 'TEST-431-add-greeting-banner', remote: 'origin', force: false },
  ]);
});

test('rows keep to their width: two labels at most, the subject always showing', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?view=/git/graph&tab=history');
  await expect(page.locator('.git-graph-view .git-graph-row').first()).toBeVisible();

  const overflows = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('.git-graph-row')).flatMap((row) => {
      const edge = row.getBoundingClientRect().right;
      const title = row.querySelector<HTMLElement>('.git-graph-title');

      const parts = Array.from(
        row.querySelectorAll<HTMLElement>('.git-graph-meta > *, .git-graph-author'),
      );

      const shown = row.querySelectorAll('.git-pill:not([data-kind="more"])').length;

      return [
        ...parts
          .filter((part) => part.getBoundingClientRect().right > edge + 1)
          .map(() => 'past the edge'),
        ...(title && title.getBoundingClientRect().width < 60 ? ['subject squeezed'] : []),
        ...(shown > 2 ? ['more than two labels'] : []),
      ];
    }),
  );

  expect(overflows).toEqual([]);
});

test('a status that fails keeps its error up, without polling it away, until Try again loads it', async ({
  page,
  openFixture,
}) => {
  const backend = gitBackend();
  let failing = true;
  let reads = 0;

  await page.clock.install();
  await fakeBackend(page, (request) => {
    if (new URL(request.url).pathname !== '/api/git/status') return backend.handle(request);

    reads += 1;

    return failing
      ? Response.json({ error: 'This checkout is gone.' }, { status: 404 })
      : backend.handle(request);
  });
  await openFixture(new URL('./GitPanel.fixture.tsx', import.meta.url));

  const notice = panel(page).getByText('This checkout is gone.');

  await expect(notice).toBeVisible();
  await page.clock.runFor(30_000);
  await expect(notice).toBeVisible();
  expect(reads).toBe(1);

  failing = false;
  await panel(page).getByRole('button', { name: 'Try again' }).click();
  await expect(panel(page).getByRole('tab', { name: /Changes/ })).toBeVisible();
  await expect(notice).toBeHidden();
  await expect(panel(page).getByRole('button', { name: /Ask Visor to commit/ })).toBeVisible();
});

test('a clean checkout says so in a line, links its history, and offers no commit to ask for', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '', { status: { staged: [], unstaged: [] } });

  await expect(panel(page).getByRole('heading', { name: 'No changes' })).toBeVisible();
  await expect(panel(page).getByRole('button', { name: /Ask Visor to commit/ })).toHaveCount(0);
  await expect(panel(page).getByRole('button', { name: 'More Git actions' })).toBeVisible();

  await panel(page).getByRole('button', { name: 'View history' }).click();
  await expect(panel(page).getByRole('tab', { name: 'History' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});
