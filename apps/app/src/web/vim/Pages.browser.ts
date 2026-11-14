import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';
import { Hono } from 'hono';

import { DEMO_CI_JOBS } from '@/demo/ci';
import { createDemoGithub } from '@/demo/github';
import { DEMO_GITHUB_JOBS, demoGh, demoJiraRest } from '@/demo/integrations';
import { DEMO_JIRA_BOARD } from '@/demo/jira-boards';
import type { ApiEnv } from '@/lib/http/middleware.server';
import { createGithubPanel } from '@/server/github/panel';
import { createPullReview } from '@/server/github/pull-review';
import { createGithubRoutes } from '@/server/github/route';
import { memoryJira } from '@/server/jira/boards.fixture';
import { createJiraRoutes } from '@/server/jira/route';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';

// The demo's Jira and GitHub answers through the real routes; nothing reaches either service.
const github = createGithubPanel(
  demoGh,
  createDemoGithub({ ...DEMO_CI_JOBS, ...DEMO_GITHUB_JOBS }),
);

const { view: jira, boards: jiraBoards } = memoryJira(demoJiraRest, {
  ...settingsFixture.settings,
  jiraBoard: DEMO_JIRA_BOARD,
});

const api = new Hono<ApiEnv>()
  .basePath('/api')
  .route(
    '/',
    createJiraRoutes({
      github,
      jira: () => jira,
      jiraBoards,
      pullReview: createPullReview(github, async () => []),
    }),
  )
  .route(
    '/',
    createGithubRoutes({
      github,
      jira: () => jira,
      jiraBoards,
      pullReview: createPullReview(github, async () => []),
    }),
  );

const openPage = async (
  page: Page,
  openFixture: (entry: URL, options?: { search?: string }) => Promise<void>,
  route: string,
) => {
  await fakeBackend(page, async (request) => {
    const response = await api.fetch(request);

    return response.status === 404
      ? Response.json({ error: 'No live services in this fixture' }, { status: 404 })
      : response;
  });
  await openFixture(new URL('./Pages.fixture.tsx', import.meta.url), {
    search: `?route=${encodeURIComponent(route)}`,
  });
};

const focusOn = (page: Page, selector: string) => page.locator(selector).first().focus();

/** Waits for focus inside what the selector, or any of a list of them, names. */
const focusInside = (page: Page, selector: string) =>
  expect(
    page.locator(
      selector
        .split(',')
        .map((part) => `${part.trim()}:focus-within`)
        .join(', '),
    ),
  ).not.toHaveCount(0);

const ctrl = (page: Page, key: string) => page.keyboard.press(`Control+${key}`);

const focusedText = (page: Page) => page.locator(':focus').textContent();

// Cards repeat their buttons' names, like each one's New chat, so rows tell apart by position.
const position = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('button, input')].indexOf(document.activeElement as Element),
  );

const router = (page: Page, expression: string) =>
  expect.poll(() => page.evaluate(`window.pagesRouter.state.location.${expression}`));

// A loading board's skeleton cards share the row class but take no focus, so wait for real ones.
const loadedCard = (page: Page) =>
  expect(page.locator('.board-card-row[role=row]').first()).toBeAttached();

test('the Jira board’s header, toolbar and columns are panes, and cards open', async ({
  page,
  openFixture,
}) => {
  await openPage(page, openFixture, '/jira/');
  await loadedCard(page);
  await focusOn(page, '#topbar-button');
  await ctrl(page, 'j');
  await focusInside(page, '.page-header');
  await ctrl(page, 'j');
  await focusInside(page, '.jira-toolbar');
  await ctrl(page, 'j');
  await focusInside(page, '.board-column[aria-label="To Do"]');
  await expect(page.locator(':focus')).toHaveAttribute('role', 'row');

  const first = (await focusedText(page)) ?? '';

  await page.keyboard.press('j');
  await expect(page.locator(':focus')).not.toHaveText(first);
  await page.keyboard.press('k');
  await expect(page.locator(':focus')).toHaveText(first);

  // Ctrl+L and Ctrl+H step between columns, scrolling the board sideways to the ones off screen.
  for (const column of ['In Progress', 'Code Review', 'QA', 'Ready to Release']) {
    await ctrl(page, 'l');
    await focusInside(page, `.board-column[aria-label="${column}"]`);
  }

  await ctrl(page, 'h');
  await focusInside(page, '.board-column[aria-label="QA"]');
  // QA is one stack for In QA and QA Passed, so j runs from one's card to the other's, and l goes
  // on to the next column's cards.
  await focusOn(page, '.board-column[aria-label="QA"] [role="row"]');
  await page.keyboard.press('j');
  await expect(page.locator(':focus')).toContainText('QA Passed');
  await page.keyboard.press('l');
  await focusInside(page, '[aria-label="Ready to Release issues"]');
  await ctrl(page, 'k');
  await focusInside(page, '.jira-toolbar');

  await ctrl(page, 'j');
  await focusInside(page, '.board-column');
  await page.keyboard.press('Enter');
  await router(page, 'pathname').toMatch(/^\/jira\/TEST-/);
});

test('the Jira issue’s header, feed, comment box and details are panes', async ({
  page,
  openFixture,
}) => {
  await openPage(page, openFixture, '/jira/TEST-412');
  await expect(page.locator('.feed-composer [data-vim-pane-focus]')).toBeAttached();
  await focusOn(page, '.pull-header button');
  await ctrl(page, 'j');
  await focusInside(page, '.feed');
  await expect(page.locator('.feed-composer:focus-within')).toHaveCount(0);
  await ctrl(page, 'l');
  await focusInside(page, '.page-aside');

  const first = (await focusedText(page)) ?? '';

  await page.keyboard.press('j');
  await expect(page.locator(':focus')).not.toHaveText(first);
  await ctrl(page, 'h');
  await focusInside(page, '.feed');
  await ctrl(page, 'j');
  await focusInside(page, '.feed-composer');
  await ctrl(page, 'k');
  await focusInside(page, '.feed');
  // Moves go by what's on screen, so the header is above the feed once it's in view.
  await page.locator('#main-content').evaluate((main) => {
    main.scrollTop = 0;
  });
  await focusOn(page, '.feed .feed-card-action');
  await ctrl(page, 'k');
  await focusInside(page, '.pull-header');
});

test('the pull request’s tabs, conversation and details are panes, and H and L switch tabs', async ({
  page,
  openFixture,
}) => {
  await openPage(page, openFixture, '/github/aperture/test-chambers/pull/124');
  await expect(page.locator('.pull-header button').first()).toBeAttached();
  await focusOn(page, '.pull-header button');
  await ctrl(page, 'j');
  await focusInside(page, '.pull-tabs');
  await ctrl(page, 'j');
  await focusInside(page, '.feed');
  await ctrl(page, 'l');
  await focusInside(page, '.page-aside');
  await ctrl(page, 'h');
  await focusInside(page, '.feed');

  await page.keyboard.press('Shift+L');
  await router(page, 'search.tab').toBe('files');
  await expect(page.locator('.diff-review-preview')).toBeAttached();
  await focusOn(page, '.diff-toolbar button');
  await ctrl(page, 'j');
  // The file tree lives in a shadow root; focus lands on its open file there.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.activeElement?.localName === 'file-tree-container' &&
          document.activeElement.shadowRoot?.activeElement?.getAttribute('role') === 'treeitem',
      ),
    )
    .toBe(true);
  await ctrl(page, 'l');
  await focusInside(page, '.diff-review-preview');
  await ctrl(page, 'h');
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.localName))
    .toBe('file-tree-container');
  await ctrl(page, 'k');
  await focusInside(page, '.diff-toolbar');
  await ctrl(page, 'k');
  await focusInside(page, '.pull-tabs');

  await page.keyboard.press('Shift+L');
  await router(page, 'search.tab').toBe('checks');
  await expect(page.locator('.checks-job').first()).toBeAttached();
  await focusOn(page, '.checks-job');
  await ctrl(page, 'l');
  await focusInside(page, '.checks-job-detail');

  const first = (await focusedText(page)) ?? '';

  await page.keyboard.press('j');
  await expect(page.locator(':focus')).not.toHaveText(first);
  await ctrl(page, 'h');
  await focusInside(page, '.checks-runs');
  await page.keyboard.press('Shift+H');
  await router(page, 'search.tab').toBe('files');
});

test('the local board’s heading and columns are panes, and cards open', async ({
  page,
  openFixture,
}) => {
  await openPage(page, openFixture, '/board');
  await loadedCard(page);
  await focusOn(page, '#topbar-button');
  await ctrl(page, 'j');
  await focusInside(page, '.board-heading');
  await focusOn(page, '.board-card-row');

  const column = () =>
    page.evaluate(() =>
      document.activeElement?.closest('.board-column')?.getAttribute('aria-label'),
    );

  const start = await column();

  await ctrl(page, 'l');
  await expect.poll(column).not.toBe(start);
  await ctrl(page, 'h');
  await expect.poll(column).toBe(start);
  await focusOn(page, '.board-card-row');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate('typeof window.opened')).toBe('string');
  await ctrl(page, 'k');
  await focusInside(page, '.filter-bar, .board-heading');
});

test('the crons header and cards are panes, and j steps through the cards’ controls', async ({
  page,
  openFixture,
}) => {
  await openPage(page, openFixture, '/bot/');
  await expect(page.locator('.crons-list button').first()).toBeAttached();
  await focusOn(page, '#topbar-button');
  await ctrl(page, 'j');
  await focusInside(page, '.bot-panel-heading');
  await focusOn(page, '.crons-list button');

  const first = await position(page);

  await page.keyboard.press('j');
  await expect.poll(() => position(page)).not.toBe(first);
  await ctrl(page, 'k');
  await focusInside(page, '.bot-panel-heading');
});

test('the projects page steps through its project cards', async ({ page, openFixture }) => {
  await openPage(page, openFixture, '/projects');
  await expect(page.locator('.project-card button').first()).toBeAttached();
  await focusOn(page, '#topbar-button');
  await ctrl(page, 'j');
  await focusInside(page, '.project-cards');

  const first = await position(page);

  await page.keyboard.press('j');
  await expect.poll(() => position(page)).not.toBe(first);
  await page.keyboard.press('Shift+G');
  await focusInside(page, '.project-card:last-child');
  await ctrl(page, 'k');
  await focusInside(page, '.topbar');
});

test('without tabs, H and L go back and forward', async ({ page, openFixture }) => {
  await openPage(page, openFixture, '/projects');
  await expect(page.locator('.project-card button').first()).toBeAttached();
  await page.evaluate(() => {
    location.hash = 'first';
    location.hash = 'second';
  });
  await focusOn(page, '.project-card button');
  await page.keyboard.press('Shift+H');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#first');
  await page.keyboard.press('Shift+L');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#second');
});
