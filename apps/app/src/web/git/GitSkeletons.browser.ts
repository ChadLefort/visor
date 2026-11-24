import type { Page } from '@playwright/test';
import fixtures from '@visor/shared/git.fixtures.json';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { gitBackend } from './git-backend.fixture';

// Each Git surface while its reads are held, then once they land: its bars, headers and rows stay
// where the skeleton put them.

type Box = number[];

const boxes = (page: Page, selectors: readonly string[]) =>
  page.evaluate((wanted) => {
    // Tree rows draw in the tree's shadow root, where the skeleton's rows stand for them.
    const rows = (root: Document | ShadowRoot): Element[] =>
      [...root.querySelectorAll('*')].flatMap((element) => [
        ...(element.matches('[data-type="item"], .git-tree-bone') ? [element] : []),
        ...(element.shadowRoot ? rows(element.shadowRoot) : []),
      ]);

    return Object.fromEntries(
      wanted.map((selector) => [
        selector,
        (selector === 'tree rows'
          ? rows(document).slice(0, 1)
          : [...document.querySelectorAll(selector.replace(/:top$/, ''))].slice(0, 2)
        ).map((element) => {
          const { left, top, width, height } = element.getBoundingClientRect();
          const box = [left, top, width, height].map(Math.round);

          // `:top` compares where a box starts, for one as tall as its text wraps.
          return selector.endsWith(':top') ? box.slice(0, 3) : box;
        }),
      ]),
    ) as Record<string, Box[]>;
  }, selectors);

const settle = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });

const shot = async (page: Page, name: string) => {
  const directory = process.env.GIT_SKELETON_SCREENSHOT_DIR;

  if (directory) await page.screenshot({ path: `${directory}/git-skel-${name}.png` });
};

/**
 * Opens the panel fixture with every Git read held, keeps the skeleton's boxes, lets the reads
 * land, and expects the same boxes from the loaded surface.
 */
const expectStill = async (
  page: Page,
  openFixture: (url: URL, options?: { search?: string }) => Promise<void>,
  name: string,
  search: string,
  selectors: readonly string[],
) => {
  const backend = gitBackend();
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  await fakeBackend(page, async (request) => {
    if (new URL(request.url).pathname.startsWith('/api/git/')) await held;

    return backend.handle(request);
  });
  await openFixture(new URL('./GitPanel.fixture.tsx', import.meta.url), { search });
  await expect(page.locator('[aria-busy="true"]').first()).toBeAttached();
  await settle(page);
  await shot(page, `${name}-loading`);

  const loading = await boxes(page, selectors);

  for (const selector of selectors) expect(loading[selector], selector).not.toHaveLength(0);

  release();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await settle(page);
  await shot(page, `${name}-loaded`);
  expect(await boxes(page, selectors)).toEqual(loading);
};

test.use({ viewport: { width: 1280, height: 860 } });

const COMMIT = fixtures.commit.id;

const SURFACES = [
  {
    name: 'code-changes',
    search: '',
    selectors: [
      '.git-panel-head',
      '.git-changes-bar',
      '.git-change-tree',
      'tree rows',
      '.git-panel-footer',
    ],
  },
  {
    name: 'code-history',
    search: '?tab=history',
    selectors: ['.git-panel-head', '.git-history-bar', '.git-graph-row'],
  },
  {
    name: 'chat-changes',
    search: '?panel=chat',
    selectors: [
      '.git-panel-head',
      '.git-changes-bar',
      '.git-scope',
      '.git-change-tree',
      '.git-panel-footer',
    ],
  },
  {
    name: 'graph',
    search: '?view=/git/graph&tab=history',
    selectors: [
      '.git-graph-view > .git-view-bar',
      '.git-graph-columns',
      '.git-graph-view .git-graph-row',
    ],
  },
  {
    name: 'commit',
    search: `?view=/git/commit/${COMMIT}&tab=history`,
    // The subject wraps as long as it is, so the header's line is compared for where it starts.
    selectors: ['.diff-file-tree-pane', '.git-commit-header:top'],
  },
  {
    name: 'change',
    search: '?view=/git/unstaged/index.html',
    selectors: ['.git-change-view > .git-view-bar', '.git-hunk-bar'],
  },
  {
    name: 'commit-files',
    search: `?panel=files&view=/git/commit/${COMMIT}`,
    selectors: ['.git-files-header', 'tree rows'],
  },
] as const;

for (const { name, search, selectors } of SURFACES)
  test(`${name} keeps its skeleton's bars and rows when Git answers`, async ({
    page,
    openFixture,
  }) => {
    await expectStill(page, openFixture, name, search, selectors);
  });
