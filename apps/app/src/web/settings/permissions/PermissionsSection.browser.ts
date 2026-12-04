import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';
import * as z from 'zod';

const PREFERENCES_KEY = 'visor:preferences:app';

const StoredSchema = z.object({ state: z.object({ notifications: z.boolean() }) });

const storedNotifications = async (page: Page) =>
  StoredSchema.parse(
    JSON.parse(
      (await page.evaluate((key) => localStorage.getItem(key), PREFERENCES_KEY)) ?? 'null',
    ),
  ).state.notifications;

test.use({ viewport: { width: 1200, height: 900 } });

const open = async (page: Page, openFixture: OpenFixture, mode = '') => {
  await openFixture(new URL('./PermissionsSection.fixture.tsx', import.meta.url), {
    search: mode ? `?mode=${mode}` : '',
    styles: mode === 'settings',
  });
  await expect(page.locator('body')).toContainText(mode ? 'Fixture ready' : 'Allow notifications');
};

const button = (page: Page, name: string, scope = 'body') =>
  page.locator(scope).getByRole('button', { name, exact: true });

const body = (page: Page) => page.locator('body');

// The fixture's desktop bridge and fetch read these, as the app would read macOS and the backend.
const setFixture = (page: Page, values: Record<string, string>) =>
  page.evaluate((values) => Object.assign(document.body.dataset, values), values);

const returnToPage = (page: Page, values: Record<string, string>) =>
  page.evaluate((values) => {
    Object.assign(document.body.dataset, values);
    window.dispatchEvent(new Event('visibilitychange'));
  }, values);

test('requests notification permission only on click and updates other consumers', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await expect(body(page)).not.toHaveAttribute('data-requested');
  await button(page, 'Allow notifications').click();
  await expect(body(page)).toContainText('Notifications are not allowed');
  await expect(body(page)).toHaveAttribute('data-requested', '1');
  await expect(page.locator('output')).toHaveText('false');
  await setFixture(page, { permission: 'granted' });
  await button(page, 'Allow notifications').click();
  await expect(page.locator('output')).toHaveText('true');
  expect(await storedNotifications(page)).toBe(true);
  // A reload waits for the new page's own load, and the new one has no mark.
  await page.reload();
  await expect(body(page)).toContainText('Allow notifications');
  await expect(body(page)).not.toHaveAttribute('data-requested');
  await button(page, 'Open Local Network Settings').click();
  await expect(body(page)).toHaveAttribute('data-pane', 'local-network');
  await page.evaluate((key) => {
    const kept = JSON.parse(localStorage.getItem(key) ?? 'null');

    localStorage.setItem(
      key,
      JSON.stringify({ ...kept, state: { ...kept.state, notifications: false } }),
    );
    window.dispatchEvent(new StorageEvent('storage', { key }));
    Storage.prototype.setItem = () => {
      throw new Error('fixture storage blocked');
    };
    document.body.dataset.permission = 'granted';
  }, PREFERENCES_KEY);
  await button(page, 'Allow notifications').click();
  await expect(page.locator('output')).toHaveText('true');
  expect(await storedNotifications(page)).toBe(false);
});

test('shows offline status only inside the instance dropdown and refreshes on opening', async ({
  page,
  openFixture,
}) => {
  const openMenu = () => page.locator('.instance-switcher').click();

  const closeMenu = async () => {
    await expect(page.locator('.instance-menu:focus-within')).toBeAttached();
    await page.keyboard.press('Escape');
    await expect(page.locator('.instance-menu')).toHaveCount(0);
  };

  const tower = (status: string) =>
    page.locator(`[aria-label="Tower, ${status}"]:not([aria-disabled="true"])`);

  await open(page, openFixture);
  await expect(body(page)).not.toContainText('Can’t reach Tower');
  await openMenu();
  await expect(tower('Offline')).toBeAttached();
  await expect(tower('Offline').locator('.instance-status')).toHaveAttribute(
    'data-state',
    'offline',
  );
  await closeMenu();
  await setFixture(page, { holdStatus: 'true' });
  await openMenu();
  await expect(tower('Checking')).toBeAttached();
  await page.evaluate(() => {
    document.body.dataset.online = 'true';
    delete document.body.dataset.holdStatus;
    window.dispatchEvent(new Event('fixture-release-status'));
  });
  await expect(page.locator('[aria-label="Tower, Online"] .instance-status')).toHaveAttribute(
    'data-state',
    'online',
  );
  await closeMenu();
  await setFixture(page, { failStatus: 'true' });
  await openMenu();
  await expect(tower('Offline')).toBeAttached();
  await expect(body(page)).not.toContainText('Can’t reach Tower');
});

const VERIFIED = '.mac-permission-row[data-verified=true]';

test('guides permission setup and verifies changes on return, including revocation', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, 'settings');
  await expect(body(page)).toContainText('Full Disk Access');

  for (const name of ['data-requested', 'data-network', 'data-open']) {
    await expect(body(page)).not.toHaveAttribute(name);
  }

  await expect(page.locator('.mac-permissions')).toHaveClass(/(?:^|\s)settings-section(?:\s|$)/);
  await expect(page.locator('.mac-permissions-list')).toHaveCSS('border-top-width', '0px');
  await expect(page.locator('.mac-permissions-list')).toHaveCSS('padding-top', '0px');
  await expect(page.locator('.mac-permission-row').first()).toHaveCSS('border-top-width', '1px');
  await expect(body(page)).toContainText('Can’t confirm');
  await expect(body(page)).toContainText(
    'Quitting Visor or closing its window leaves the backend running.',
  );
  await expect(body(page)).toContainText('Settings, Instances');
  await button(page, 'Open Accessibility Settings').click();
  await expect(body(page)).toHaveAttribute('data-pane', 'accessibility');
  await expect(body(page)).toContainText('Let the bot see and use other apps.');
  await button(page, 'Open Full Disk Access Settings').click();
  await expect(body(page)).toHaveAttribute('data-pane', 'full-disk');
  await expect(body(page)).not.toContainText('Approved');
  await page.setViewportSize({ width: 390, height: 900 });
  // Three rows show one; the first, as before.
  await button(page, 'Show Visor in Finder').first().focus();
  await page.keyboard.press('Enter');
  await expect(body(page)).toHaveAttribute('data-reveal', '1');
  await button(page, 'Request access').click();
  await expect(body(page)).toHaveAttribute('data-network', '1');
  await expect(body(page)).toContainText('Asked macOS.');
  await expect(body(page)).toContainText('Can’t confirm');
  await expect(body(page)).not.toContainText('Approved');
  await expect(page.locator(VERIFIED)).toHaveCount(0);
  await returnToPage(page, { disk: 'true', accessibility: 'true', permission: 'granted' });
  await expect(page.locator(VERIFIED)).toHaveCount(3);
  await expect(body(page)).toContainText('Confirmed');
  await expect(body(page)).toContainText('Can’t confirm');
  await expect(page.locator('output')).toHaveText('false');
  await returnToPage(page, { disk: 'false', accessibility: 'false', permission: 'denied' });
  await expect(body(page)).not.toContainText('Approved');
  await expect(body(page)).toContainText('Can’t confirm');
  await expect(page.locator(VERIFIED)).toHaveCount(0);
  await setFixture(page, { failAction: 'true' });
  await button(page, 'Open Full Disk Access Settings').click();
  await expect(body(page)).toContainText('Could not open System Settings.');
  await expect(body(page)).not.toContainText('Approved');
});

test('clears verification when rechecking fails and restores it on retry', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, 'settings');
  await expect(body(page)).toContainText('Can’t confirm');
  await setFixture(page, { disk: 'true', permission: 'granted' });
  await button(page, 'Check again').click();
  await expect(body(page)).toContainText('Confirmed');
  await expect(body(page)).toContainText('Approved');
  await setFixture(page, { failChecks: 'true' });
  await button(page, 'Check again').click();
  await expect(body(page)).toContainText('Could not check permissions.');
  await expect(body(page)).not.toContainText('Approved');
  await expect(body(page)).not.toContainText('Confirmed');
  await expect(body(page)).toContainText('Can’t confirm');
  await page.evaluate(() => delete document.body.dataset.failChecks);
  await button(page, 'Check again').click();
  await expect(body(page)).toContainText('Confirmed');
  await expect(body(page)).toContainText('Approved');
});

for (const mode of ['browser', 'remote']) {
  test(`hides local Mac permission controls in ${mode} views`, async ({ page, openFixture }) => {
    await open(page, openFixture, mode);
    await expect(body(page)).not.toContainText('macOS permissions');
    await expect(body(page)).not.toHaveAttribute('data-checks');
    await expect(body(page)).not.toHaveAttribute('data-status-reads');
  });
}

test('confirms linked restarts, skips offline members and restarts this backend last', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await expect(body(page)).toContainText('Restart all backends');
  await expect(body(page)).not.toHaveAttribute('data-restarted');
  await button(page, 'Restart backend on Tower').click();
  await expect(body(page)).toContainText('Restart Tower?');
  await expect(body(page)).not.toHaveAttribute('data-restarted');
  await button(page, 'Cancel', '[role=alertdialog]').click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await button(page, 'Restart all backends').click();
  await expect(body(page)).toContainText('Restart all linked backends?');
  await button(page, 'Restart all backends', '[role=alertdialog]').click();
  await expect(body(page)).toHaveAttribute('data-restarted', 'Tower,This Mac');
  await expect(body(page)).not.toContainText('Restarting backends…');
  await expect(body(page)).toContainText('Skipped: not reachable');
});
