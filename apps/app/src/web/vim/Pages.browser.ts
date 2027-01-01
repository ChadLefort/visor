import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import { Hono } from 'hono';

import { createDemoGithub } from '~/demo/github';
import { DEMO_JIRA_BOARD } from '~/demo/jira-boards';
import { createDemoJira } from '~/demo/jira/jira';
import { createDemoGh } from '~/demo/pulls/gh';
import { DEMO_GITHUB_JOBS } from '~/demo/runs/runs';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { createGithubPanel } from '~/server/github/panel';
import { createPullChat } from '~/server/github/pull-chat';
import { createGithubRoutes } from '~/server/github/route';
import { memoryJira } from '~/server/jira/boards.fixture';
import { createJiraRoutes } from '~/server/jira/route';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';

const github = createGithubPanel(createDemoGh(), createDemoGithub(DEMO_GITHUB_JOBS));

const { view: jira, boards: jiraBoards } = memoryJira(createDemoJira().rest, {
  ...settingsFixture.settings,
  jiraBoard: DEMO_JIRA_BOARD,
});

const api = new Hono<ApiEnv>()
  .basePath('/api')
  .route(
    '/',
    createJiraRoutes(
      {
        github,
        jira: () => jira,
        jiraBoards,
        jiraLogins: { view: async () => undefined, save: async () => {} },
        pullChat: createPullChat(github, async () => []),
      },
      () => {},
    ),
  )
  .route(
    '/',
    createGithubRoutes(
      {
        github,
        jira: () => jira,
        jiraBoards,
        jiraLogins: { view: async () => undefined, save: async () => {} },
        pullChat: createPullChat(github, async () => []),
      },
      () => {},
      async () => new Set(),
    ),
  );

const openPage = async (
  page: Page,
  openFixture: (entry: URL, options?: { search?: string }) => Promise<void>,
  route: string,
  search = '',
) => {
  await fakeBackend(page, async (request) => {
    const response = await api.fetch(request);

    return response.status === 404
      ? Response.json({ error: 'No live services in this fixture' }, { status: 404 })
      : response;
  });
  await openFixture(new URL('./Pages.fixture.tsx', import.meta.url), {
    search: `?route=${encodeURIComponent(route)}${search}`,
  });
};

const focusOn = (page: Page, selector: string) => page.locator(selector).first().focus();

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

const position = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('button, input')].indexOf(document.activeElement as Element),
  );

const router = (page: Page, expression: string) =>
  expect.poll(() => page.evaluate(`window.pagesRouter.state.location.${expression}`));

const loadedCard = (page: Page) =>
  expect(page.locator('.board-card-row[role=row]').first()).toBeAttached();

test('the Jira board’s page bar and columns are panes, and cards open', async ({
  page,
  openFixture,
}) => {
  await openPage(page, openFixture, '/jira/');
  await loadedCard(page);
  await focusOn(page, '#topbar-button');
  await ctrl(page, 'j');
  await focusInside(page, '.page-bar');
  await ctrl(page, 'j');
  await focusInside(page, '.board-column[aria-label="To Do"]');
  await expect(page.locator(':focus')).toHaveAttribute('role', 'row');

  const first = (await focusedText(page)) ?? '';

  await page.keyboard.press('j');
  await expect(page.locator(':focus')).not.toHaveText(first);
  await page.keyboard.press('k');
  await expect(page.locator(':focus')).toHaveText(first);

  for (const column of ['In Progress', 'Code Review', 'QA', 'Ready to Release']) {
    await ctrl(page, 'l');
    await focusInside(page, `.board-column[aria-label="${column}"]`);
  }

  await ctrl(page, 'h');
  await focusInside(page, '.board-column[aria-label="QA"]');
  await focusOn(page, '.board-column[aria-label="QA"] [role="row"]');
  await page.keyboard.press('j');
  await expect(page.locator(':focus')).toContainText('QA Passed');
  await page.keyboard.press('l');
  await focusInside(page, '[aria-label="Ready to Release issues"]');
  await ctrl(page, 'k');
  await focusInside(page, '.page-bar');

  await ctrl(page, 'j');
  await focusInside(page, '.board-column');
  await page.keyboard.press('Enter');
  await router(page, 'pathname').toMatch(/^\/jira\/TEST-/);
});

test('a page bar in the top row is a pane beside the top bar’s own buttons', async ({
  page,
  openFixture,
}) => {
  await openPage(page, openFixture, '/jira/', '&topRow');
  await loadedCard(page);
  await expect(page.locator('.topbar .page-bar')).toBeVisible();
  await focusOn(page, '.board-column[aria-label="To Do"] [role="row"]');
  await ctrl(page, 'k');
  await focusInside(page, '.page-bar');
  await ctrl(page, 'l');
  await expect(page.locator('#topbar-button')).toBeFocused();
  await ctrl(page, 'h');
  await focusInside(page, '.page-bar');
  await ctrl(page, 'j');
  await focusInside(page, '.board-column');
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

  await page.locator('body').evaluate((body) => body.setAttribute('data-vim-tile', 'current'));
  await focusOn(page, '.diff-toolbar button');
  await ctrl(page, 'j');
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.localName))
    .toBe('file-tree-container');
  await page.keyboard.press('Shift+L');
  await router(page, 'search.tab').toBe('checks');
});

test('the crons page bar and rows are panes, and j steps through the rows’ controls', async ({
  page,
  openFixture,
}) => {
  await openPage(page, openFixture, '/bot/crons');
  await expect(page.locator('.cron-rows button').first()).toBeAttached();
  await focusOn(page, '#topbar-button');
  await ctrl(page, 'j');
  await focusInside(page, '.page-bar');
  await focusOn(page, '.cron-rows button');

  const first = await position(page);

  await page.keyboard.press('j');
  await expect.poll(() => position(page)).not.toBe(first);
  await ctrl(page, 'k');
  await focusInside(page, '.page-bar');
});

test('the Work home steps through its project cards', async ({ page, openFixture }) => {
  await openPage(page, openFixture, '/work');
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
  await openPage(page, openFixture, '/work');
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
