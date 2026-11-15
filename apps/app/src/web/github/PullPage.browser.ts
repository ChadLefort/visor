import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { createGithubPanel } from '@/server/github/panel';

// The composer is CodeMirror, so typing, quoting and native focus stay in Chrome; the GitHub
// link's refresh is in PullPage.test.tsx.
const avatar = 'https://avatars.githubusercontent.com/u/123';
const author = { login: 'actual-commenter', avatarUrl: avatar };

type Comment = { author: typeof author; body: string; createdAt: string };

const COMPOSER = '.feed-composer .cm-content';
const SUBMIT = '.feed-composer button[type=submit]';

/**
 * Opens the pull on a fake `gh` that records its reads and comments, and can refuse comments. Given
 * `held`, the pull's read waits for it, and the page is left loading.
 */
const fixture = async (
  page: Page,
  openFixture: (entry: URL) => Promise<void>,
  comments: Comment[] = [],
  fields: Record<string, unknown> = {},
  held?: Promise<void>,
) => {
  let reads = 0;
  let writes = 0;
  let refuse = false;

  const panel = createGithubPanel(async (args) => {
    if (args[0] === 'pr' && args[1] === 'comment') {
      writes += 1;

      if (refuse) throw new Error('Fixture refusal');

      comments.push({ author, body: args.at(-1) ?? '', createdAt: '2026-11-01T12:00:00Z' });

      return '';
    }

    reads += 1;

    return JSON.stringify({
      data: {
        viewer: { login: 'actual-commenter' },
        repository: {
          squashMergeAllowed: true,
          pullRequest: {
            number: 1,
            repository: { nameWithOwner: 'fixture/ready' },
            title: 'Original pull title',
            url: '/external-github-fixture',
            author: { login: 'different-pr-author' },
            state: 'OPEN',
            headRefName: 'fixture',
            baseRefName: 'main',
            headRefOid: 'a'.repeat(40),
            updatedAt: '2026-11-01T12:00:00Z',
            comments: { nodes: comments },
            ...fields,
          },
        },
      },
    });
  });

  await fakeBackend(page, async (request) => {
    const path = new URL(request.url).pathname;

    if (path === '/api/github/pulls/fixture/ready/1') {
      await held;

      return Response.json(await panel.readPull('fixture/ready', 1));
    }

    if (path === '/api/github/pulls/fixture/ready/1/comments' && request.method === 'POST') {
      const body: unknown = await request.json();

      if (!body || typeof body !== 'object' || !('body' in body) || typeof body.body !== 'string')
        return Response.json({ error: 'Invalid fixture comment' }, { status: 400 });

      try {
        await panel.comment('fixture/ready', 1, body.body);

        return Response.json({ ok: true });
      } catch {
        return Response.json({ error: 'Fixture refused comment' }, { status: 403 });
      }
    }

    if (path.endsWith('/diff')) return Response.json({ patch: '' });

    if (path === '/api/github/avatar')
      return new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="blue"/></svg>',
        { headers: { 'content-type': 'image/svg+xml' } },
      );

    return undefined;
  });
  // The pull's link, which the page shows rather than follows.
  await fakeBackend(page, () => new Response('External PR fixture'), '**/external-github-fixture');
  await openFixture(new URL('./PullReady.fixture.tsx', import.meta.url));

  if (!held) {
    await expect(page.locator('#pull-title')).toBeAttached();
    await expect(page.locator(`${COMPOSER}[contenteditable=true]`)).toBeAttached();
  }

  return {
    reads: () => reads,
    writes: () => writes,
    refuse: (value: boolean) => {
      refuse = value;
    },
  };
};

test('quote reply focuses the reply box with the caret after the quote, even from Preview', async ({
  page,
  openFixture,
}) => {
  await fixture(page, openFixture, [
    { author, body: 'Worth quoting', createdAt: '2026-11-01T11:00:00Z' },
  ]);
  await page.locator('.feed-composer .markdown-editor-tabs > :last-child').click();
  await expect(page.locator('.feed-composer [inert]')).toBeAttached();
  await page.getByLabel('Quote reply', { exact: true }).click();
  await expect(page.locator(COMPOSER)).toBeFocused();
  await page.keyboard.insertText('My reply');
  await expect(page.locator('.feed-composer .cm-line')).toHaveText([
    '> Worth quoting',
    '',
    'My reply',
  ]);
});

// The color an element draws in, then the danger token's and the body text's beside it.
const colors = (element: Element) => {
  const probe = document.createElement('span');

  probe.style.color = 'var(--danger)';
  element.append(probe);

  const drawn = [
    getComputedStyle(element).color,
    getComputedStyle(probe).color,
    getComputedStyle(document.body).color,
  ];

  probe.remove();

  return drawn;
};

test('conflicts with the base branch read in the danger color, in the Merge section and the state icon', async ({
  page,
  openFixture,
}) => {
  await fixture(page, openFixture, [], {
    reviewDecision: 'APPROVED',
    mergeable: 'CONFLICTING',
    mergeStateStatus: 'DIRTY',
  });
  await expect(page.getByText('Resolve the conflicts with the base branch first.')).toBeVisible();

  const status = page.locator('.pull-merge-status', { hasText: 'Conflicts with the base branch' });
  // The tabs' pinned title, which draws the same icon as the pull request lists.
  const icon = page.locator('.pull-tabs-title .pull-state-icon');

  await expect(icon).toHaveAttribute('aria-label', 'Open, conflicts with the base branch');

  for (const element of [status, icon]) {
    const [color, danger, text] = await element.evaluate(colors);

    expect(color).toBe(danger);
    expect(color).not.toBe(text);
  }
});

for (const width of [1280, 390]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, isMobile: width < 760 });

    test(`posted comments use the returned GitHub author and avatar, including retry at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      const f = await fixture(page, openFixture);

      await page.locator(COMPOSER).focus();
      await page.keyboard.insertText('A real author, not the PR author');
      f.refuse(true);
      await page.locator(SUBMIT).click();
      await expect(page.locator('body')).toContainText('Fixture refused comment');
      await expect(page.locator('.feed-card .avatar-image')).toHaveCount(0);
      await expect(page.locator(COMPOSER)).toHaveText('A real author, not the PR author');
      // On a phone the toast sits over the composer's buttons, so it's closed before trying again.
      await page.locator('.toast-close').click();
      f.refuse(false);
      await page.locator(SUBMIT).click();
      await expect(
        page.locator('.feed-card strong').filter({ hasText: /^actual-commenter$/ }),
      ).not.toHaveCount(0);
      await expect(page.locator('.feed-card img.avatar-image')).toHaveAttribute(
        'src',
        `/api/github/avatar?u=${encodeURIComponent(avatar)}`,
      );
      await expect(page.locator(SUBMIT)).toBeDisabled();
      expect(f.writes()).toBe(2);
      expect(f.reads()).toBe(2);
    });
  });
}

const HEADER_PARTS = [
  '.pull-header',
  '.pull-header h1',
  '.pull-header .page-actions',
  '.pull-tabs',
  '.page-columns',
  '.feed > :first-child',
  '.page-aside > :first-child',
] as const;

// Where each part of the page sits, rounded to the pixel.
const places = (page: Page) =>
  page.evaluate(
    (parts) =>
      parts.map((selector) => {
        const box = document.querySelector(selector)?.getBoundingClientRect();

        return box && [box.left, box.top, box.width, box.height].map(Math.round);
      }),
    HEADER_PARTS,
  );

for (const width of [1280, 390])
  test(`the pull request lands where its skeleton stood: header, actions, tabs and the feed's top, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const { promise, resolve } = Promise.withResolvers<void>();

    await page.setViewportSize({ width, height: 900 });

    try {
      await fixture(
        page,
        openFixture,
        [{ author, body: 'Looks good once CI is green.', createdAt: '2026-11-01T11:00:00Z' }],
        // A title as long as most, which a phone wraps onto a second line.
        { title: 'Show saved carts on the account page', additions: 50, deletions: 14 },
        promise,
      );
      await expect(page.locator('[role="status"][aria-busy="true"]')).toBeAttached();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const loading = await places(page);
      // Refresh, Ask Visor, GitHub and Review, each at its own size.
      const bones = await page.locator('.pull-header .page-actions > *').count();

      resolve();
      await expect(page.locator('#pull-title')).toBeAttached();
      await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
      await expect(page.locator('.pull-header .page-actions > *')).toHaveCount(bones);

      // The header, its title and actions and the tabs hold still; the columns, the feed's and the
      // side column's first boxes start where they did, however long their content.
      const loaded = await places(page);

      expect(loaded.slice(0, 4)).toEqual(loading.slice(0, 4));
      expect(loaded[4]?.slice(0, 3)).toEqual(loading[4]?.slice(0, 3));

      const [feed, aside] = loaded.slice(5);

      // On a phone the side column comes first, as long as the fixture's facts make it.
      if (width > 760) expect(feed?.slice(0, 3)).toEqual(loading[5]?.slice(0, 3));

      expect(aside?.slice(0, 3)).toEqual(loading[6]?.slice(0, 3));
    } finally {
      resolve();
    }
  });

// Every card of the feed and every section of the side column, to the pixel.
const conversationBoxes = (page: Page) =>
  page.evaluate(() =>
    ['.page-columns', '.feed > .feed-card:not(.feed-composer)', '.page-aside > *'].map((selector) =>
      [...document.querySelectorAll(selector)].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();

        return [left, top, width, height].map(Math.round);
      }),
    ),
  );

for (const width of [1280, 390])
  test(`coming back, the feed and the side column are as the pull request showed them last time, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const comments = [
      { author, body: 'Looks good once CI is green.', createdAt: '2026-11-01T11:00:00Z' },
      {
        author,
        body: `${'A longer comment that wraps. '.repeat(12)}`,
        createdAt: '2026-11-01T11:30:00Z',
      },
    ];

    // A title as long as most, which a phone wraps onto a second line, as its skeleton does.
    const fields = { title: 'Show saved carts on the account page', additions: 50, deletions: 14 };

    await page.setViewportSize({ width, height: 900 });
    await fixture(page, openFixture, comments, fields);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    const shown = await conversationBoxes(page);
    const { promise, resolve } = Promise.withResolvers<void>();

    try {
      await fixture(page, openFixture, comments, fields, promise);
      await expect(page.locator('[role="status"][aria-busy="true"]')).toBeAttached();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const loading = await conversationBoxes(page);

      resolve();
      await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
      expect(loading).toEqual(shown);
      expect(await conversationBoxes(page)).toEqual(loading);
    } finally {
      resolve();
    }
  });
