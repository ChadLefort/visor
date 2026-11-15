import type { Page } from '@playwright/test';

import { visit } from '../demo.fixture';
import { OUTSIDE_CONTAINER, VISUAL } from './capture.fixture';
import { capture, expect, inEachTheme, test, WIDE } from './screen.fixture';

test.skip(!VISUAL, OUTSIDE_CONTAINER);

const PULL = '/github/aperture/test-chambers/pull/124';

const openBoard = async (page: Page) => {
  await visit(page, '/board');
  await expect(page.getByRole('grid', { name: 'Ready tickets' }).getByRole('row')).toBeVisible();
};

const openJira = async (page: Page) => {
  await visit(page, '/jira');
  await expect(
    page.getByRole('grid', { name: 'To Do issues' }).getByRole('row').first(),
  ).toBeVisible();
};

const openPull = async (page: Page, tab?: 'files' | 'checks') => {
  await visit(page, tab ? `${PULL}?tab=${tab}` : PULL);
  await expect(
    page.getByRole('heading', { level: 1, name: /^Show saved carts on the account page/ }),
  ).toBeVisible();
};

inEachTheme((shot) => {
  test('the Board', async ({ page }) => {
    await openBoard(page);
    await capture(page, shot('board.png'));
  });

  test('Jira', async ({ page }) => {
    await openJira(page);
    await capture(page, shot('jira.png'));
  });

  test('a Jira issue', async ({ page }) => {
    await visit(page, '/jira/TEST-421');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Send a welcome email after onboarding' }),
    ).toBeVisible();
    await capture(page, shot('jira-issue.png'));
  });

  test('GitHub', async ({ page }) => {
    await visit(page, '/github');

    await expect(
      page.getByRole('link', { name: /Show saved carts on the account page/ }),
    ).toBeVisible();
    await capture(page, shot('github.png'));
  });

  test("a pull request's conversation", async ({ page }) => {
    await openPull(page);
    await capture(page, shot('pull.png'));
  });

  test("a pull request's changed files", async ({ page }) => {
    await openPull(page, 'files');
    await expect(page.getByRole('main').getByText('<SavedCarts />').first()).toBeVisible();
    await capture(page, shot('pull-files.png'));
  });
});

test("a pull request's checks", async ({ page }) => {
  await openPull(page, 'checks');
  await capture(page, 'one-dark-pull-checks.png');
});

// With the demo project's chats open.
test('Projects', async ({ page }) => {
  await visit(page, '/projects');
  await page.getByRole('button', { name: '3 chats' }).click();

  await expect(
    page.getByRole('grid', { name: 'test-chambers chats' }).getByRole('row'),
  ).toHaveCount(3);
  await capture(page, 'one-dark-projects.png');
});

test('the Archive', async ({ page }) => {
  await visit(page, '/');
  await page.getByRole('button', { name: /^Archived/ }).click();

  await expect(
    page.getByRole('grid', { name: 'Archived conversations' }).getByText('Morning briefing'),
  ).toBeVisible();
  await capture(page, 'one-dark-archive.png');
});

test.describe('wide', () => {
  test.use({ viewport: WIDE });

  test('the Board', async ({ page }) => {
    await openBoard(page);
    await capture(page, 'one-dark-wide-board.png');
  });

  test('a pull request', async ({ page }) => {
    await openPull(page, 'files');
    await capture(page, 'one-dark-wide-pull-files.png');
  });
});
