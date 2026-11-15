import type { Page } from '@playwright/test';

import { visit } from '../demo.fixture';
import { OUTSIDE_CONTAINER, VISUAL } from './capture.fixture';
import {
  capture,
  captureDialog,
  capturePart,
  chatPath,
  expect,
  homeSettled,
  inEachTheme,
  test,
  WIDE,
} from './screen.fixture';

test.skip(!VISUAL, OUTSIDE_CONTAINER);

const openHome = async (page: Page) => {
  await visit(page, '/');
  await homeSettled(page);
};

inEachTheme((shot) => {
  test('Home and Needs you', async ({ page }) => {
    await openHome(page);
    await capture(page, shot('home.png'));
  });
});

test('Home, wide', async ({ page }) => {
  await page.setViewportSize(WIDE);
  await openHome(page);
  await capture(page, 'one-dark-wide-home.png');
});

test('the sidebar collapsed', async ({ page }) => {
  await openHome(page);
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();

  await expect(page.getByRole('button', { name: 'Show sidebar' })).toBeVisible();

  try {
    await capture(page, 'one-dark-sidebar-collapsed.png');
  } finally {
    // The sidebar remembers, for every page after.
    await page.getByRole('button', { name: 'Show sidebar' }).click();
  }
});

test('the command palette', async ({ page }) => {
  await openHome(page);
  await page.keyboard.press('ControlOrMeta+p');

  await expect(page.getByLabel('Search Visor')).toBeVisible();
  await captureDialog(page, 'one-dark-command-palette.png');
});

// Picking a theme the server won't save says so, and offers to try again.
test('a toast', async ({ page }) => {
  await page.route('**/api/appearance', (route) =>
    route.fulfill({ status: 500, json: { error: 'The disk is full.' } }),
  );
  await visit(page, '/settings/appearance');
  await page.getByText('GitHub Light', { exact: true }).click();

  const toast = page
    .locator('.toast')
    .filter({ has: page.getByRole('alert').filter({ hasText: "Couldn't change the theme" }) });

  await capturePart(toast, 'one-dark-toast.png');
});

// Jira's search before anything is typed.
test('an empty state', async ({ page }) => {
  await visit(page, '/jira?tab=search');

  await expect(page.getByText(/^Search TEST, GEL, or CORE/)).toBeVisible();
  await capture(page, 'one-dark-empty.png');
});

// A pull request the demo's GitHub doesn't have.
test('an error state', async ({ page }) => {
  await visit(page, '/github/aperture/test-chambers/pull/999');

  await expect(
    page.getByText(/^GitHub couldn't find that pull request or repository/),
  ).toBeVisible();
  await capture(page, 'one-dark-error.png');
});

// Another instance, on a host that only exists here.
const WHEATLEY = 'https://wheatley.aperture.example';

/**
 * The Mac app's window, which the page knows by the bridge its preload adds: no title bar, so the
 * page makes room for its window buttons, and the instances it can switch between.
 */
test.describe('in the Mac app', () => {
  test.beforeEach(({ page }) =>
    page.addInitScript((WHEATLEY) => {
      const none = () => () => {};

      Object.assign(window, {
        visorDesktop: {
          capabilities: { notifications: false, windowLook: false, frame: true },
          instances: [
            { name: 'Chell’s Mac', url: location.origin, color: 'teal' },
            { name: 'Wheatley', url: WHEATLEY, color: 'blue' },
          ],
          switchInstance: () => {},
          notify: () => false,
          requestNotificationPermission: async () => 'unavailable',
          dismissNotification: () => {},
          onNavigate: none,
          onMenu: none,
          placeButtons: () => {},
          setMenuKeys: () => {},
          setMenuViews: () => {},
          requestWindowLook: () => {},
          onWindowLook: none,
          clearBrowser: () => {},
        },
      });
    }, WHEATLEY),
  );

  test('Home', async ({ page }) => {
    await openHome(page);
    await expect(page.locator('html[data-desktop-frame]')).toBeAttached();
    await capture(page, 'one-dark-desktop-home.png');
  });

  test('a chat', async ({ page }) => {
    await visit(page, await chatPath(page.request, 'Draft a short changelog entry for this week.'));
    await expect(page.locator('html[data-desktop-frame]')).toBeAttached();
    await capture(page, 'one-dark-desktop-chat.png');
  });

  test('the instance switcher', async ({ page }) => {
    // This Mac's server checks that the other instance answers.
    await page.route('**/api/instances/status*', (route) =>
      route.fulfill({ json: { [WHEATLEY]: true } }),
    );
    await openHome(page);
    await page.getByRole('button', { name: /^Instance: / }).click();
    await capturePart(page.getByRole('menu'), 'one-dark-instance-switcher.png');
  });
});
