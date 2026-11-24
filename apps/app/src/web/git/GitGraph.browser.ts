import type { Locator, Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { gitBackend } from './git-backend.fixture';
import { HUGE_COMMITS, hugeCommit } from './git-graph.fixture';

const rows = (page: Page) => page.locator('.git-graph-row');

const open = async (
  page: Page,
  openFixture: (url: URL, options?: { search?: string }) => Promise<void>,
  variant: string,
) => {
  const backend = gitBackend({ huge: true });

  await fakeBackend(page, backend.handle);
  await openFixture(new URL('./GitGraph.fixture.tsx', import.meta.url), {
    search: `?variant=${variant}`,
  });

  return backend;
};

test.use({ viewport: { width: 1280, height: 900 } });

for (const variant of ['panel', 'table']) {
  test(`the ${variant} graph of a 100,000-commit repository draws only the rows in view and pages as it scrolls`, async ({
    page,
    openFixture,
  }) => {
    const started = Date.now();
    const backend = await open(page, openFixture, variant);

    await expect(rows(page).first()).toBeVisible();

    const firstPaint = Date.now() - started;

    expect(backend.graphPages).toHaveLength(1);
    expect(await rows(page).count()).toBeLessThan(60);
    await expect(page.getByText(/\+\d+ branches folded/)).toBeVisible();

    const scroller = page.locator('.git-graph-rows');
    const scrolled = Date.now();

    for (let step = 0; step < 5; step++) {
      const height = await scroller.evaluate((element) => element.scrollHeight);

      await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      await expect
        .poll(() => scroller.evaluate((element) => element.scrollHeight))
        .toBeGreaterThan(height);
    }

    expect(backend.graphPages.length).toBeGreaterThan(5);
    expect(backend.graphPages.length).toBeLessThan(HUGE_COMMITS / 200);
    expect(await rows(page).count()).toBeLessThan(60);

    // Reported, not gated: timings here depend on the machine.
    test
      .info()
      .annotations.push(
        { type: 'first paint ms', description: String(firstPaint) },
        { type: 'five pages scrolled ms', description: String(Date.now() - scrolled) },
      );
  });
}

test('a graph whose refs moved while it scrolled starts again from its first page', async ({
  page,
  openFixture,
}) => {
  const backend = gitBackend({ huge: true, expireCursor: true });

  await fakeBackend(page, backend.handle);
  await openFixture(new URL('./GitGraph.fixture.tsx', import.meta.url));
  await expect(rows(page).first()).toBeVisible();
  await page
    .locator('.git-graph-rows')
    .evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect
    .poll(() => backend.graphPages.filter((search) => !search.includes('cursor')).length)
    .toBe(2);
  await expect(rows(page).first()).toBeVisible();
});

// The Graph tab as Code opens it, beside the panel, on the demo's shared answers.
const openGraph = async (
  page: Page,
  openFixture: (url: URL, options?: { search?: string }) => Promise<void>,
) => {
  const backend = gitBackend();

  await fakeBackend(page, backend.handle);
  await openFixture(new URL('./GitPanel.fixture.tsx', import.meta.url), {
    search: '?view=/git/graph',
  });

  const graph = page.getByRole('region', { name: 'Graph' });

  await expect(graph.locator('.git-graph-row').first()).toBeVisible();

  return { backend, graph };
};

const label = (graph: Locator, name: string) => graph.locator(`.git-pill[title="${name}"]`);

const posted = (backend: ReturnType<typeof gitBackend>, path: string) =>
  backend.requests.filter((request) => request.path === path).map(({ body }) => body);

const graphQueries = (backend: ReturnType<typeof gitBackend>) =>
  backend.graphPages.map((search) => new URLSearchParams(search));

// How far a label's ring reaches past what the rows around it show: an outline adds its width and
// offset; a border or inset shadow stays in the label's box. Nothing drawn past a clipping row shows.
const clippedRing = (pill: Locator) =>
  pill.evaluate((element) => {
    const style = getComputedStyle(element);

    const reach =
      style.outlineStyle === 'none'
        ? 0
        : Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);

    const ring = element.getBoundingClientRect();
    let cut = 0;

    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const clips = getComputedStyle(parent).overflow !== 'visible';
      const box = parent.getBoundingClientRect();

      if (clips)
        cut = Math.max(cut, box.top - (ring.top - reach), ring.bottom + reach - box.bottom);
    }

    return cut;
  });

// A mouse drag, pressed off the middle: React Aria takes a press dead in the middle of an element
// for a screen reader's, and starts its keyboard drag instead.
const drag = async (
  page: Page,
  from: Locator,
  to: Locator,
  whileOver: () => Promise<void> = async () => {},
) => {
  const [start, end] = await Promise.all([from.boundingBox(), to.boundingBox()]);

  if (!start || !end) throw new Error('What to drag isn’t showing.');

  await page.mouse.move(start.x + 12, start.y + 5);
  await page.mouse.down();
  await page.mouse.move(end.x + 12, end.y + 5, { steps: 4 });
  await whileOver();
  await page.mouse.up();
};

test('a branch dropped on another opens its actions beside the target, previews one in place, and Confirm runs it', async ({
  page,
  openFixture,
}) => {
  const { backend, graph } = await openGraph(page, openFixture);
  const target = label(graph, 'TEST-433-sign-in-copy');

  // Held over the target, its ring shows whole inside the row that clips its overflow.
  await drag(page, label(graph, 'TEST-431-add-greeting-banner'), target, async () => {
    await expect(target).toHaveAttribute('data-drop-target');
    expect(await clippedRing(target)).toBeLessThan(0.5);
  });

  const popover = page.getByRole('dialog', {
    name: 'TEST-431-add-greeting-banner onto TEST-433-sign-in-copy',
  });

  // Each choice says what it does under its name.
  await expect(popover.getByRole('menuitem')).toHaveText([
    /^Rebase onto TEST-433-sign-in-copyReplays this branch's commits on top of TEST-433/,
    /^Merge into TEST-433-sign-in-copyAdds a merge commit to TEST-433/,
    /^Fast-forward TEST-433-sign-in-copyMoves TEST-433-sign-in-copy up to TEST-431/,
  ]);

  const [at, opened] = await Promise.all([target.boundingBox(), popover.boundingBox()]);

  expect(Math.abs((opened?.x ?? 0) - (at?.x ?? 0))).toBeLessThan(24);
  expect(Math.abs((opened?.y ?? 0) - ((at?.y ?? 0) + (at?.height ?? 0)))).toBeLessThan(24);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  await popover.getByRole('menuitem', { name: 'Rebase onto TEST-433-sign-in-copy' }).click();
  await expect(
    popover.getByText('Rebase TEST-431-add-greeting-banner (2 commits) onto TEST-433-sign-in-copy'),
  ).toBeVisible();
  await expect(popover.getByRole('region', { name: 'It would stop on' })).toContainText(
    'src/greeting.ts',
  );
  await popover.getByRole('button', { name: 'Rebase', exact: true }).click();
  await expect
    .poll(() => posted(backend, '/api/git/action'))
    .toEqual([
      {
        action: { kind: 'rebase', onto: 'TEST-433-sign-in-copy' },
        confirm: 'confirm-token',
        override: false,
      },
    ]);
  await expect(popover).toBeHidden();
});

test('a whole row dropped on a row with a branch offers what dropping its branch on that label would', async ({
  page,
  openFixture,
}) => {
  const { graph } = await openGraph(page, openFixture);

  const rowWith = (name: string) =>
    graph.locator('.git-graph-row', { has: page.locator(`.git-pill[title="${name}"]`) }).first();

  const [start, end] = await Promise.all([
    rowWith('TEST-431-add-greeting-banner').boundingBox(),
    rowWith('TEST-433-sign-in-copy').boundingBox(),
  ]);

  if (!start || !end) throw new Error('The rows aren’t showing.');

  // Pressed and let go well away from either label, at the target row's middle.
  await page.mouse.move(start.x + start.width * 0.7, start.y + start.height / 2 - 4);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width * 0.7, end.y + end.height / 2, { steps: 6 });
  await page.mouse.up();

  await expect(
    page
      .getByRole('dialog', { name: 'TEST-431-add-greeting-banner onto TEST-433-sign-in-copy' })
      .getByRole('menuitem'),
  ).toHaveText([/^Rebase onto/, /^Merge into/, /^Fast-forward/]);
});

test('a commit dropped on a branch offers cherry-picking it, and a branch on a remote branch a push', async ({
  page,
  openFixture,
}) => {
  const { backend, graph } = await openGraph(page, openFixture);

  await drag(
    page,
    graph.getByText('TEST-431: Add the banner styles'),
    label(graph, 'TEST-433-sign-in-copy'),
  );
  await page.getByRole('menuitem', { name: 'Cherry-pick onto TEST-433-sign-in-copy' }).click();
  await expect.poll(() => posted(backend, '/api/git/preview').length).toBe(1);
  await page.keyboard.press('Escape');
  await drag(
    page,
    label(graph, 'TEST-431-add-greeting-banner'),
    label(graph, 'origin/TEST-431-add-greeting-banner'),
  );
  await page.getByRole('menuitem', { name: 'Push to origin' }).click();
  await expect.poll(() => posted(backend, '/api/git/preview').length).toBe(2);
  expect(posted(backend, '/api/git/preview')).toEqual([
    {
      kind: 'cherry-pick',
      commits: [expect.stringMatching(/^53e65e9/)],
      onto: 'TEST-433-sign-in-copy',
    },
    { kind: 'push', branch: 'TEST-431-add-greeting-banner', remote: 'origin', force: false },
  ]);
});

test('a branch drags from the keyboard: Enter picks it up, Tab finds a branch, Enter drops it there', async ({
  page,
  openFixture,
}) => {
  await openGraph(page, openFixture);

  // A keyboard drag hides all but its drop targets from assistive tech, so the Graph region with them.
  const view = page.locator('.git-graph-view');
  const target = label(view, 'TEST-433-sign-in-copy');

  const source = label(view, 'TEST-431-add-greeting-banner');

  // From its row, as a keyboard reaches it: past the row's drag handle to the label.
  await view
    .locator('.git-graph-row', {
      has: page.locator('.git-pill[title="TEST-431-add-greeting-banner"]'),
    })
    .focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(source).toBeFocused();
  expect(await clippedRing(source)).toBeLessThan(0.5);
  await page.keyboard.press('Enter');

  for (let step = 0; step < 10; step++) {
    await page.keyboard.press('Tab');

    if (await target.evaluate((element) => element === document.activeElement)) break;
  }

  await expect(target).toBeFocused();
  // The ring of the label it would land on shows whole, inside the row that clips its overflow.
  await expect(target).toHaveAttribute('data-drop-target');
  expect(await clippedRing(target)).toBeLessThan(0.5);
  await page.keyboard.press('Enter');
  await expect(
    page
      .getByRole('dialog', { name: 'TEST-431-add-greeting-banner onto TEST-433-sign-in-copy' })
      .getByRole('menuitem', { name: 'Rebase onto TEST-433-sign-in-copy' }),
  ).toBeFocused();
});

test("a commit's menu offers what can be done with it, and its reset asks before it runs", async ({
  page,
  openFixture,
}) => {
  const { backend, graph } = await openGraph(page, openFixture);

  await graph
    .getByText('TEST-412: Show saved carts on the account page')
    .click({ button: 'right' });
  await expect(page.getByRole('menuitem')).toHaveText([
    'Open commit',
    'Ask Visor about this commit',
    'Check out this commit',
    'Create branch here…',
    'Merge into TEST-431-add-greeting-banner',
    'Rebase TEST-431-add-greeting-banner onto 88f4470',
    'Cherry-pick onto TEST-431-add-greeting-banner',
    'Revert this commit',
    'Reset TEST-431-add-greeting-banner to here',
    'Copy SHA',
  ]);
  await page.getByRole('menuitem', { name: 'Reset TEST-431-add-greeting-banner to here' }).hover();
  await page.getByRole('menuitem', { name: 'Hard, dropping changes' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Reset TEST-431-add-greeting-banner to 88f4470' }),
  ).toBeVisible();
  expect(posted(backend, '/api/git/preview')).toEqual([
    { kind: 'reset', to: expect.stringMatching(/^88f4470/), mode: 'hard' },
  ]);
  expect(posted(backend, '/api/git/action')).toEqual([]);
});

test("Ask Visor about a commit from its menu asks with the commit's whole id", async ({
  page,
  openFixture,
}) => {
  const { backend, graph } = await openGraph(page, openFixture);

  await graph
    .getByText('TEST-412: Show saved carts on the account page')
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Ask Visor about this commit' }).click();
  await expect
    .poll(() => posted(backend, '/api/git/ask'))
    .toEqual([{ intent: 'explain', commit: expect.stringMatching(/^88f4470[a-f0-9]{33}$/) }]);
});

test("a search by SHA counts the server's match, and Enter opens it", async ({
  page,
  openFixture,
}) => {
  const { graph } = await openGraph(page, openFixture);
  const search = graph.getByRole('searchbox', { name: 'Search commits' });

  await search.fill('nothing');
  await expect(graph.getByRole('status')).toHaveText('No matches');
  await search.fill('81458c8');
  await expect(graph.getByRole('status')).toHaveText('1 of 1');
  await search.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened.at(-1)))
    .toMatch(/^\/git\/commit\/81458c8/);
});

test('an author picked shows as a chip that asks the server for their commits, and goes when removed', async ({
  page,
  openFixture,
}) => {
  const { backend, graph } = await openGraph(page, openFixture);

  await graph.getByRole('button', { name: 'All authors' }).click();
  await page.getByRole('option', { name: /Doug Rattmann/ }).click();
  await page.keyboard.press('Escape');

  const chip = graph.getByRole('button', { name: 'Remove author Doug Rattmann' });

  await expect(chip).toBeVisible();
  await expect
    .poll(() => graphQueries(backend).at(-1)?.getAll('author'))
    .toEqual(['doug.rattmann@aperture.example']);
  await chip.click();
  await expect(chip).toBeHidden();
  await expect.poll(() => graphQueries(backend).at(-1)?.has('author')).toBe(false);
});

test("the author list shows each author's picture, name and email on one line, without counts", async ({
  page,
  openFixture,
}) => {
  const { graph } = await openGraph(page, openFixture);

  await graph.getByRole('button', { name: 'All authors' }).click();

  const chell = page.getByRole('option', { name: /Chell Johnson/ });

  await expect(chell.locator('img')).toHaveAttribute('src', '/api/git/avatar/u5001');
  await expect(page.getByRole('option')).toHaveCount(3);
  await expect(page.locator('.filter-chip-count')).toHaveCount(0);
  await expect(chell.locator('[slot="description"]')).toHaveCSS('text-overflow', 'ellipsis');
  await expect(chell.locator('[slot="description"]')).toHaveCSS('white-space', 'nowrap');
});

test("a branch's menu focuses the graph on it, and Unfocus lets go", async ({
  page,
  openFixture,
}) => {
  const { backend, graph } = await openGraph(page, openFixture);

  await label(graph, 'TEST-433-sign-in-copy').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Focus' }).click();
  await expect(
    graph.getByRole('button', { name: 'Remove focus TEST-433-sign-in-copy' }),
  ).toBeVisible();
  await expect
    .poll(() => graphQueries(backend).at(-1)?.getAll('focus'))
    .toEqual(['TEST-433-sign-in-copy']);
  await label(graph, 'TEST-433-sign-in-copy').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Unfocus' }).click();
  await expect(
    graph.getByRole('button', { name: 'Remove focus TEST-433-sign-in-copy' }),
  ).toBeHidden();
  await expect.poll(() => graphQueries(backend).at(-1)?.has('focus')).toBe(false);
});

test('a SHA found pages deep reads history until its row comes, and brings it into view', async ({
  page,
  openFixture,
}) => {
  const backend = gitBackend({ huge: true });
  const found = hugeCommit(650);

  await fakeBackend(page, backend.handle);
  await openFixture(new URL('./GitPanel.fixture.tsx', import.meta.url), {
    search: '?view=/git/graph',
  });

  const graph = page.getByRole('region', { name: 'Graph' });

  await expect(graph.locator('.git-graph-row').first()).toBeVisible();
  await graph.getByRole('searchbox', { name: 'Search commits' }).fill(found.short);
  await expect(graph.getByRole('status')).toHaveText('1 of 1');
  await expect(graph.getByRole('row', { name: found.subject })).toBeInViewport();
});
