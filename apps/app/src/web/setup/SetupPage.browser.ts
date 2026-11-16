import type { Page } from '@playwright/test';
import type { SettingsSnapshot } from '@visor/shared/settings';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { jiraBackend } from '@/web/jira/jira-backend.fixture';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';

// What setup saves and where it goes is in Setup.test.tsx; these need a phone's layout.

const snapshot: SettingsSnapshot = {
  ...settingsFixture,
  settings: { ...settingsFixture.settings, setupRerun: true },
  restartRequired: false,
};

// A rerun has reached every step, so the step list opens any of them; then the window narrows.
const openStep = async (page: Page, openFixture: OpenFixture, title: string) => {
  await fakeBackend(page, (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings') return Response.json(snapshot);

    // gh signed in, so the GitHub step shows its choice.
    if (pathname === '/api/setup/tools')
      return Response.json([{ tool: 'gh', installed: true, signedIn: true }]);

    return undefined;
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await openFixture(new URL('./SetupPage.fixture.tsx', import.meta.url));
  await page.locator('.setup-steps button').filter({ hasText: title }).click();
  await page.setViewportSize({ width: 390, height: 844 });
};

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox();

  if (!found) throw new Error(`${selector} isn't on screen.`);

  return found;
};

test('on a phone, Ready has Edit buttons a finger can hit and a one-line step count', async ({
  page,
  openFixture,
}) => {
  await openStep(page, openFixture, 'Ready');
  await expect(page.getByRole('button', { name: 'Edit You' })).toBeVisible();
  // The rows slide in, and a box measured mid-slide is a fraction short.
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations().map(({ finished }) => finished));
  });

  for (const edit of await page.locator('.setup-summary-row > .text-button').all()) {
    const size = await edit.boundingBox();

    expect(Math.round(size?.width ?? 0)).toBeGreaterThanOrEqual(44);
    expect(Math.round(size?.height ?? 0)).toBeGreaterThanOrEqual(44);
  }

  const count = page.locator('.setup-count');

  await expect(count).toHaveText('Step 10 of 10');

  const lineHeight = await count.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight));

  expect((await box(page, '.setup-count')).height).toBeLessThan(lineHeight * 1.5);
});

test('on a phone, a project row shows its whole path rather than cutting the folder off', async ({
  page,
  openFixture,
}) => {
  await openStep(page, openFixture, 'Projects');

  const detail = page.locator('.repository-detail').first();

  await expect(detail).toContainText('chambers');
  expect(await detail.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('the step rail fits all ten steps on a laptop and as a phone bar', async ({
  page,
  openFixture,
}) => {
  await openStep(page, openFixture, 'Appearance');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('.setup-steps li')).toHaveCount(10);

  // A short step, so the rail is what sets the card's height.
  const [rail, last] = await Promise.all([
    box(page, '.setup-rail'),
    box(page, '.setup-steps li:last-child'),
  ]);

  expect(last.y + last.height).toBeLessThanOrEqual(rail.y + rail.height);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
    true,
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.setup-progress span')).toHaveCount(10);
  expect(
    await page.locator('.setup-rail').evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("on a phone, GitHub's three choices fit without scrolling the page sideways", async ({
  page,
  openFixture,
}) => {
  await openStep(page, openFixture, 'GitHub');
  await expect(page.getByRole('radio', { name: "Only my organizations'" })).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("in the desktop app's window, Jira's mapping lanes fit their statuses and Ready's keys sit on their line", async ({
  page,
  openFixture,
}) => {
  const jira = jiraBackend();

  await fakeBackend(page, (request) =>
    new URL(request.url).pathname === '/api/settings'
      ? Response.json(snapshot)
      : jira.handleRequest(request),
  );
  // The Mac app's window opens at 1440 by 960.
  await page.setViewportSize({ width: 1440, height: 960 });
  await openFixture(new URL('./SetupPage.fixture.tsx', import.meta.url));
  await page.locator('.setup-steps button').filter({ hasText: 'Jira' }).click();

  const next = page.getByRole('button', { name: 'Continue' });

  await expect(page.getByText('Connected to Jira')).toBeVisible();
  await next.click();
  await page.locator('.setup-jira-board').first().click();
  await next.click();

  const lanes = page.locator('.jira-map-lanes-work > *');

  await expect(lanes).toHaveCount(5);

  for (const width of await lanes.evaluateAll((items) =>
    items.map((item) => item.getBoundingClientRect().width),
  ))
    expect(width).toBeGreaterThanOrEqual(150);

  await next.click();
  await next.click();

  const keys = page.locator('.setup-jira-keys .jira-key');

  await expect(keys.first()).toBeVisible();

  const line = await keys.first().evaluate((key) => {
    const row = key.closest('li');
    const icon = row?.querySelector('svg')?.getBoundingClientRect();
    const badge = key.getBoundingClientRect();

    return { icon: icon && icon.top + icon.height / 2, badge: badge.top + badge.height / 2 };
  });

  expect(Math.abs((line.icon ?? 0) - line.badge)).toBeLessThanOrEqual(1.5);
});
