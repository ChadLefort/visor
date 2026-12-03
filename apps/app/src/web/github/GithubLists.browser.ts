import type { Page } from '@playwright/test';
import type { GithubPull, GithubPulls, GithubRun } from '@visor/shared/github/github';
import { withStanding } from '@visor/shared/github/github-stage';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { pageBoxes, settledOn } from '~/web/panels/page-boxes.fixture';

const pull = (
  number: number,
  repository: string,
  options: Partial<Pick<GithubPull, 'review' | 'labels' | 'stack' | 'checks'>> = {},
): GithubPull =>
  withStanding({
    repository,
    number,
    title: `Change ${number} to how the shop takes payments`,
    url: `https://github.com/${repository}/pull/${number}`,
    author: 'owner',
    draft: false,
    state: 'open',
    branch: `TEST-${number}-change-how-the-shop-takes`,
    base: 'main',
    additions: 10,
    deletions: 2,
    review: 'required',
    mergeable: 'mergeable',
    checks: 'passed',
    labels: [],
    updatedAt: '2026-11-01T12:00:00Z',
    stage: 'review',
    statusLabel: 'Review required',
    ...options,
  });

const stacked = (number: number, position: number) =>
  pull(number, 'example/site', {
    labels: position > 1 ? [{ name: 'checkout' }] : [],
    stack: { number: 7, position, size: 3 },
    checks: position === 2 ? 'failed' : 'passed',
  });

type Lists = { pulls: GithubPulls; every: GithubPull[] };

const OWN: GithubPulls = {
  login: 'owner',
  authored: [
    stacked(13, 3),
    stacked(12, 2),
    stacked(11, 1),
    pull(20, 'example/app', { labels: [{ name: 'bug' }, { name: 'mobile' }], review: 'none' }),
  ],
  reviewing: [pull(30, 'example/api', { review: 'changes', labels: [{ name: 'speed' }] })],
};

const ELSEWHERE = pull(40, 'acme/billing');

const FULL: Lists = { pulls: OWN, every: [...OWN.authored, ...OWN.reviewing, ELSEWHERE] };

const EMPTY: Lists = { pulls: { login: 'owner', authored: [], reviewing: [] }, every: [] };

const run = (id: number, state: GithubRun['state']): GithubRun => ({
  repository: 'example/site',
  id,
  title: `Run ${id}`,
  workflow: id % 2 ? 'CI' : 'Preview',
  branch: `TEST-${id}-change-how-the-shop-takes`,
  event: 'pull_request',
  state,
  url: `https://github.com/example/site/actions/runs/${id}`,
  createdAt: '2026-11-01T12:00:00Z',
});

const RUNS = [run(1, 'failed'), run(2, 'passed'), run(3, 'running')];

const listsBackend = (lists: Lists, held?: Promise<void>) => async (request: Request) => {
  const { pathname } = new URL(request.url);

  if (!pathname.startsWith('/api/')) return undefined;

  await held;

  if (pathname === '/api/github/pulls') return Response.json(lists.pulls);

  if (pathname === '/api/github/pulls/all') return Response.json(lists.every);

  if (pathname === '/api/github/runs') {
    return Response.json(lists.pulls.authored.length ? RUNS : []);
  }

  return Response.json({ error: 'No live services in this fixture.' }, { status: 404 });
};

const PARTS = [
  '.page-header',
  '.page-title',
  '.page-tabs',
  '.page-filters',
  '.page-card',
  '.page-rows > li',
  '.pull-stack-timeline > li',
  '.page-empty',
] as const;

const boxes = (page: Page) => pageBoxes(page, PARTS);

const open = async (
  page: Page,
  openFixture: (entry: URL, options?: { search?: string }) => Promise<void>,
  tab: string,
) =>
  openFixture(new URL('./PullHistory.fixture.tsx', import.meta.url), {
    search: `?route=${encodeURIComponent(`/github/${tab ? `?tab=${tab}` : ''}`)}`,
  });

const settled = (page: Page) => expect(page.locator('[aria-busy], .bone')).toHaveCount(0);

const loadHeld = async (
  page: Page,
  openFixture: Parameters<typeof open>[1],
  tab: string,
  lists: Lists,
) => {
  const { promise, resolve } = Promise.withResolvers<void>();

  try {
    await fakeBackend(page, listsBackend(lists, promise));
    await open(page, openFixture, tab);
    await expect(page.locator('[role="status"][aria-busy="true"]')).toBeAttached();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    const loading = await boxes(page);

    resolve();
    await settled(page);

    return { loading, loaded: await boxes(page) };
  } finally {
    resolve();
  }
};

const TABS = [
  ['', 'Your PRs'],
  ['review', 'Review requests'],
  ['all', 'All PRs'],
  ['actions', 'Actions'],
] as const;

for (const width of [1280, 390]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, isMobile: width < 760 });

    for (const [tab, name] of TABS) {
      test(`${name} lands where the skeleton of its last visit stood, cards, rows and stacks and all, at ${width}px`, async ({
        page,
        openFixture,
      }) => {
        await fakeBackend(page, listsBackend(FULL));
        await open(page, openFixture, tab);
        await settled(page);

        const { loading, loaded } = await loadHeld(page, openFixture, tab, FULL);

        expect(loaded['.page-rows > li'].length).toBeGreaterThan(0);
        expect(settledOn(loaded, loading)).toEqual(loading);
      });
    }

    test(`an empty list's skeleton holds its note's place, and the note lands there, at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await fakeBackend(page, listsBackend(EMPTY));
      await open(page, openFixture, '');
      await expect(page.getByText('Nothing open here right now.')).toBeVisible();

      const { loading, loaded } = await loadHeld(page, openFixture, '', EMPTY);

      expect(loaded['.page-empty']).toHaveLength(1);
      expect(settledOn(loaded, loading)).toEqual(loading);
    });

    test(`on a first visit the header, tabs and filters hold still while the list loads at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      const { loading, loaded } = await loadHeld(page, openFixture, 'all', FULL);

      // The login's bone can only guess its width before it has loaded here, so the title is left
      // out; the header around it keeps its size.
      for (const part of ['.page-header', '.page-tabs'] as const) {
        expect(loaded[part]).toEqual(loading[part]);
      }

      // The usual filters stand in until the list says which it has: state, repository and label.
      expect(loaded['.page-filters']).toEqual(loading['.page-filters']);
      expect(loaded['.page-card'][0]?.slice(0, 3)).toEqual(loading['.page-card'][0]?.slice(0, 3));
    });
  });
}

test("while the lists load, no tab claims a count it doesn't have yet", async ({
  page,
  openFixture,
}) => {
  const { promise, resolve } = Promise.withResolvers<void>();

  try {
    await fakeBackend(page, listsBackend(FULL, promise));
    await open(page, openFixture, 'review');
    await expect(page.locator('[role="status"][aria-busy="true"]')).toBeAttached();
    await expect(page.locator('.page-tabs .subtle-count .bone')).toHaveCount(3);
    await expect(page.getByText('Nothing open here right now.')).toHaveCount(0);
    resolve();
    await expect(page.locator('.page-tabs .subtle-count')).toHaveText(['4', '1', '6']);
  } finally {
    resolve();
  }
});

test('All PRs lists a pull request that only the search of every account and organization found', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, listsBackend(FULL));
  await open(page, openFixture, 'all');
  await settled(page);
  await expect(page.getByText(ELSEWHERE.title)).toBeVisible();
  await expect(page.getByText(ELSEWHERE.repository)).toBeVisible();
});
