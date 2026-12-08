import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { gitBackend } from './git-backend.fixture';
import { hugeCommit } from './git-graph.fixture';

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

  const confirm = page.getByRole('alertdialog', { name: 'Discard changes?' });

  await expect(confirm.getByRole('region', { name: 'It would lose' })).toBeVisible();
  expect(actions(backend)).toEqual([]);
  await confirm.getByRole('button', { name: 'Discard changes' }).click();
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

  const confirm = page.getByRole('alertdialog', { name: 'Pull?' });

  await expect(confirm.getByText(/have both moved on/)).toBeVisible();
  await expect(confirm.getByRole('button', { name: 'Pull', exact: true })).toHaveCount(0);
  await expect(confirm.getByRole('button', { name: 'Rebase onto upstream' })).toBeVisible();
  await expect(confirm.getByRole('button', { name: 'Merge upstream' })).toBeVisible();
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
    .toMatch(/^\/git\/commit\/ef177b3/);
  await expect(page.getByRole('region', { name: /^Commit ef177b3/ })).toBeVisible();
});

test("the tree's row menu stages a file, and a directory's menu its whole directory", async ({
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
  expect(await rowMenu(page, 'Unstaged/')).toEqual(['Stage', 'Discard changes']);
  expect(await rowMenu(page, 'Unstaged/index.html')).toEqual([
    'Open diff',
    'Copy path',
    'Stage',
    'Discard changes',
  ]);

  await open(page, openFixture, '?panel=scope');
  await expect(page.locator('[data-item-path="src/"]')).toBeVisible();
  expect(await rowMenu(page, 'src/')).toEqual(['Copy path']);
  expect(await rowMenu(page, 'index.html')).toEqual(['Open diff', 'Copy path']);
});

test("a branch with all of main can't rebase onto it", async ({ page, openFixture }) => {
  await open(page, openFixture);
  await panel(page).getByRole('button', { name: 'More Git actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Rebase onto main' })).toBeDisabled();
});

test('a rebase that ran offers Undo, which asks the server to undo it', async ({
  page,
  openFixture,
}) => {
  const backend = await open(page, openFixture, '', {
    status: { main: { name: 'main', ahead: 2, behind: 1 } },
  });

  await panel(page).getByRole('button', { name: 'More Git actions' }).click();
  await page.getByRole('menuitem', { name: 'Rebase onto main' }).click();
  await page
    .getByRole('alertdialog', { name: 'Rebase?' })
    .getByRole('button', { name: 'Rebase', exact: true })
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
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened.at(-1)))
    .toBe('chat:TEST-431');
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

test('a clean checkout says so in a line, links its history, and keeps commit controls disabled', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '', { status: { staged: [], unstaged: [] } });

  await expect(panel(page).getByRole('heading', { name: 'No changes' })).toBeVisible();
  await expect(panel(page).getByRole('textbox', { name: 'Commit message' })).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'Generate commit message' })).toBeDisabled();
  await expect(panel(page).getByRole('button', { name: 'Ask Visor to commit' })).toBeDisabled();
  await expect(panel(page).getByRole('button', { name: 'Commit', exact: true })).toBeDisabled();
  await expect(
    panel(page).locator('.git-panel-head').getByRole('button', { name: 'More Git actions' }),
  ).toBeVisible();
  await expect(panel(page).getByRole('group', { name: 'Show changes as' })).toHaveCount(0);

  await panel(page).getByRole('button', { name: 'View history' }).click();
  await expect(panel(page).getByRole('tab', { name: 'History' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('the commit composer keeps drafts across tabs, clears only on success, and supports sparkle generation and Ask Visor', async ({
  page,
  openFixture,
}) => {
  const backend = await open(page, openFixture);
  const editor = panel(page).getByRole('textbox', { name: 'Commit message' });

  await editor.click();
  await page.keyboard.type('Draft commit message');
  await panel(page).getByRole('tab', { name: 'History' }).click();
  await panel(page)
    .getByRole('tab', { name: /Changes/ })
    .click();
  await expect(editor).toContainText('Draft commit message');

  await panel(page)
    .getByRole('button', { name: /Commit message model/ })
    .click();
  await page
    .getByRole('dialog', { name: 'Commit message model' })
    .getByRole('row', { name: /Claude Haiku 5\.5/ })
    .click();
  await expect(panel(page).getByRole('button', { name: /Claude Haiku 5\.5/ })).toBeVisible();

  await panel(page).getByRole('button', { name: 'Generate commit message' }).click();
  await expect(editor).toContainText('Add greeting banner to home page');
  expect(backend.requests.find(({ path }) => path === '/api/git/commit-message')?.body).toEqual({
    provider: 'anthropic',
    modelId: 'claude-haiku-5-5',
  });

  await panel(page).getByRole('button', { name: 'Commit', exact: true }).click();
  await expect
    .poll(() => actions(backend))
    .toEqual([
      {
        action: { kind: 'commit', message: 'Add greeting banner to home page' },
        override: false,
      },
    ]);
  await expect(editor).not.toContainText('Add greeting banner to home page');
  await expect(panel(page).getByRole('button', { name: 'Commit', exact: true })).toBeDisabled();

  await panel(page).getByRole('button', { name: 'Ask Visor to commit' }).click();
  await expect
    .poll(() => backend.requests.find(({ path }) => path === '/api/git/ask')?.body)
    .toEqual({ intent: 'commit' });
});

test('a failed commit keeps the typed message in the composer', async ({ page, openFixture }) => {
  await open(page, openFixture, '', {
    commitResult: { outcome: 'failed', message: 'Pre-commit hook failed.', output: 'lint failed' },
  });

  const editor = panel(page).getByRole('textbox', { name: 'Commit message' });

  await editor.click();
  await page.keyboard.type('Keep this message');
  await panel(page).getByRole('button', { name: 'Commit', exact: true }).click();
  await expect(page.getByText('Pre-commit hook failed.')).toBeVisible();
  await expect(editor).toContainText('Keep this message');
});

test("Code's Git panel resizes as the chat's panel does, and both keep the width", async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, gitBackend().handle);
  await openFixture(new URL('./CodeGitResize.fixture.tsx', import.meta.url));

  const side = page.locator('.git-side');
  const handle = page.getByRole('separator', { name: 'Resize details sidebar' });
  const chat = page.getByRole('status', { name: 'Chat panel width' });

  await expect(side).toBeVisible();

  const before = (await side.boundingBox())?.width ?? 0;
  const grip = await handle.boundingBox();

  expect(Math.round(before)).toBe(Number(await chat.textContent()));
  await page.mouse.move((grip?.x ?? 0) + 4, (grip?.y ?? 0) + 200);
  await page.mouse.down();
  await page.mouse.move((grip?.x ?? 0) - 96, (grip?.y ?? 0) + 200, { steps: 5 });
  await page.mouse.up();

  await expect
    .poll(async () => Math.round((await side.boundingBox())?.width ?? 0))
    .toBe(Math.round(before) + 100);
  await expect(chat).toHaveText(String(Math.round(before) + 100));

  await page.reload();
  await expect
    .poll(async () => Math.round((await side.boundingBox())?.width ?? 0))
    .toBe(Math.round(before) + 100);
});

test('Against a commit picks one by search, shows its changes to read, and names it', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?panel=chat');

  const compare = panel(page).getByRole('button', { name: /Working tree/ });

  await compare.click();
  await page.getByRole('option', { name: 'Against a commit…' }).click();

  const picker = page.getByRole('dialog', { name: 'Compare against a commit' });

  await expect(picker.getByRole('searchbox', { name: 'Search commits' })).toBeFocused();
  await page.keyboard.type('81458c876d2f68388097650e47fcf4f15fa402c5');
  await expect(picker.getByRole('option')).toHaveCount(1);
  await expect(picker.getByRole('option')).toContainText('81458c8');
  await picker.getByRole('option', { name: /Greet test subjects by name/ }).click();

  await expect(picker).toBeHidden();
  await expect(panel(page).getByRole('button', { name: /Against 81458c8/ })).toBeVisible();
  await expect(page.locator('[data-item-path="index.html"]')).toBeVisible();
  await expect(page.locator('[data-item-path="src/banner.ts"]')).toBeVisible();
  expect(await rowMenu(page, 'index.html')).toEqual(['Open diff', 'Copy path']);

  await panel(page)
    .getByRole('button', { name: /Against 81458c8/ })
    .click();
  await expect(page.getByRole('option')).toHaveText([
    'Working tree',
    'Against main',
    'Against its base branch',
    'Against 81458c8',
    'Against a commit…',
  ]);
});

test("History's Compare with working tree opens Changes against that commit", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?panel=chat');
  await panel(page).getByRole('tab', { name: 'History' }).click();

  const row = panel(page).getByRole('row', { name: /TEST-431: Greet test subjects by name/ });

  await row.first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Compare with working tree' }).click();

  await expect(panel(page).getByRole('tab', { name: /Changes/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(panel(page).getByRole('button', { name: /Against 81458c8/ })).toBeVisible();
  await expect(page.locator('[data-item-path="src/banner.ts"]')).toBeVisible();
});

test("Against a commit finds one pages back by the server's search, reading history until it comes", async ({
  page,
  openFixture,
}) => {
  const backend = await open(page, openFixture, '?panel=chat', { huge: true });
  const deep = hugeCommit(650);

  await panel(page)
    .getByRole('button', { name: /Working tree/ })
    .click();
  await page.getByRole('option', { name: 'Against a commit…' }).click();
  await page.keyboard.type(deep.id);

  const picker = page.getByRole('dialog', { name: 'Compare against a commit' });

  await expect(picker.getByRole('option')).toHaveCount(1);
  await expect(picker.getByRole('option')).toContainText(deep.id.slice(0, 7));
  expect(backend.graphPages.some((search) => search.includes(`query=${deep.id}`))).toBe(true);
});

test('arrow keys and Vim h/l walk the changes toolbar across compare and layout toggles', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?vim&panel=chat');

  const bar = panel(page).getByRole('toolbar', { name: 'Changes view' });
  const compare = bar.getByRole('button', { name: /Working tree/ });
  const tree = bar.getByRole('button', { name: 'As a tree' });
  const list = bar.getByRole('button', { name: 'As a list' });

  await compare.focus();
  await page.keyboard.press('ArrowRight');
  await expect(tree).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(list).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tree).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(compare).toBeFocused();

  await page.keyboard.press('l');
  await expect(tree).toBeFocused();
  await page.keyboard.press('l');
  await expect(list).toBeFocused();
  await page.keyboard.press('h');
  await expect(tree).toBeFocused();
  await page.keyboard.press('h');
  await expect(compare).toBeFocused();
});

test('multi-selecting tree rows shows bulk actions and stages them without opening files', async ({
  page,
  openFixture,
}) => {
  const backend = await open(page, openFixture);
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  const row = (path: string) => page.locator(`[data-item-path="${path}"]`);

  await row('Unstaged/index.html').click({ modifiers: [modifier] });
  await row('Unstaged/notes.md').click({ modifiers: [modifier] });

  const bar = panel(page).getByRole('group', { name: 'Selected files' });

  await expect(bar).toContainText('2 selected');
  expect(await page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual([]);

  await row('Unstaged/notes.md').click({ button: 'right' });

  const items = page.getByRole('menu', { name: 'Actions' }).getByRole('menuitem');

  await expect(items).toHaveText(['Stage 2 files', 'Discard 2 files']);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Actions' })).toHaveCount(0);
  await expect(bar).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);

  await row('Unstaged/index.html').click({ modifiers: [modifier] });
  await row('Unstaged/notes.md').click({ modifiers: ['Shift'] });
  await expect(bar).toContainText('2 selected');
  await bar.getByRole('button', { name: 'Stage' }).click();

  await expect(row('Staged/index.html')).toBeVisible();
  await expect(row('Staged/notes.md')).toBeVisible();
  expect(actions(backend)).toEqual([
    {
      action: { kind: 'stage', selection: { paths: ['index.html', 'notes.md'] } },
      override: false,
    },
  ]);
});

test('clicking an untracked file in the chat Git panel opens a direct change preview', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?panel=chat');

  const row = (path: string) => page.locator(`[data-item-path="${path}"]`);

  expect(await rowMenu(page, 'Unstaged/notes.md')).toEqual([
    'View file',
    'Copy path',
    'Stage',
    'Discard changes',
  ]);

  await row('Unstaged/notes.md').click();
  await row('Unstaged/index.html').click();

  const opened = await page.evaluate(() =>
    (window as unknown as { opened: string[] }).opened.map((entry) => JSON.parse(entry) as unknown),
  );

  expect(opened).toEqual([
    { kind: 'change', side: 'unstaged', path: 'notes.md' },
    { kind: 'diff', scope: 'working', file: 'index.html' },
  ]);
});
