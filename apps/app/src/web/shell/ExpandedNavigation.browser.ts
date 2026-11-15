import type { Page } from '@playwright/test';
import { backendCaughtUp, expect, fakeBackend, test as base } from '@visor/testing/browser.fixture';

import { crowdingFrameButtons } from '@/desktop/frame-buttons.fixture';

// The page with its diff, PR and terminal, and the API requests it made, which nothing answers.
const test = base.extend<{ requests: string[] }>({
  requests: [
    async ({ page, openFixture }, use) => {
      const requests: string[] = [];

      await fakeBackend(page, (request) => {
        requests.push(request.url);

        // No route answers here; an empty object would read as a real, empty answer.
        return Response.json({ error: 'Not in this fixture.' }, { status: 404 });
      });
      await openFixture(new URL('./ExpandedNavigation.fixture.tsx', import.meta.url));
      await expect(page.locator('[aria-label="View diff"]')).toBeAttached();
      await page.evaluate(() =>
        Object.assign(window, {
          visorDesktop: {
            placeButtons: (spot: string) => {
              document.documentElement.dataset.frameButtons = spot;
            },
          },
        }),
      );
      await use(requests);
    },
    { auto: true },
  ],
});

const rect = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const { x, width, right } = element.getBoundingClientRect();

    return { x, width, right };
  });

// Where the diff's heading starts its text, past the rail and the window's buttons.
const headingStart = (page: Page) =>
  page
    .locator('.diff-heading')
    .evaluate(
      (heading) =>
        heading.getBoundingClientRect().x + parseFloat(getComputedStyle(heading).paddingLeft),
    );

const button = (page: Page, text: string) => page.getByRole('button', { name: text, exact: true });
const rails = (page: Page) => page.locator('.sidebar-rail');
const frameButtons = (page: Page) => page.locator('html');

test('keeps the single rail interactive inside an expanded diff modal and closes it on navigation', async ({
  page,
}) => {
  await page.locator('[aria-label="View diff"]').click();
  await expect(
    page.locator('.diff-overlay-expanded .expanded-rail-slot .workspace-nav').first(),
  ).toBeAttached();
  await expect(rails(page)).toHaveCount(1);
  expect(await rect(page, '.diff-overlay-expanded .sidebar-rail')).toMatchObject({
    x: 0,
    width: 60,
  });
  expect(await headingStart(page)).toBeGreaterThanOrEqual(154);
  await page.locator('.diff-overlay-expanded [aria-label="Chats"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.diff-overlay')).toHaveCount(0);
  await expect(rails(page)).toHaveCount(1);
  await expect(page.locator('.workspace-nav[aria-label="Chats"]')).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('scrolls the diff with j and Ctrl+D after its header button is clicked', async ({ page }) => {
  const preview = page.locator('.diff-overlay .diff-preview');
  const scrollTop = () => preview.evaluate((element) => element.scrollTop);

  await page.locator('[aria-label="View diff"]').click();
  await expect(preview).toBeAttached();
  await preview.evaluate((element) => {
    if (!(element instanceof HTMLElement)) return;

    element.style.height = '10px';
    element.style.flex = 'none';
  });
  await page.locator('[aria-label="Restore diff size"]').click();
  await expect(page.locator('[aria-label="Expand diff"]')).toBeAttached();
  await page.keyboard.press('j');
  await expect.poll(scrollTop).toBeGreaterThan(0);

  const stepped = await scrollTop();

  await page.keyboard.press('Control+d');
  await expect.poll(scrollTop).toBeGreaterThan(stepped);
});

test('restores the rail to the still-expanded PR after a stacked fullscreen terminal closes', async ({
  page,
}) => {
  const expandedRail = page.locator(
    '.pull-panel-frame[data-expanded] .expanded-rail-slot .workspace-nav',
  );

  await button(page, 'Expand PR files').click();
  await expect(expandedRail.first()).toBeAttached();

  for (let opening = 0; opening < 2; opening++) {
    await button(page, 'Full screen terminal').click();
    await expect(
      page.locator('.terminal-panel[data-full] .expanded-rail-slot .workspace-nav').first(),
    ).toBeAttached();
    await expect(rails(page)).toHaveCount(1);
    await expect(page.locator('.pull-panel-frame[data-expanded]')).toBeAttached();
    await button(page, 'Restore terminal').click();
    await expect(expandedRail.first()).toBeAttached();
    await expect(rails(page)).toHaveCount(1);
  }

  await page.locator('.pull-panel-frame[data-expanded] [aria-label="Chats"]').click();
  await expect(page.locator('.pull-panel-frame[data-expanded]')).toHaveCount(0);
  await expect(page.locator('.workspace-nav[aria-label="Chats"]')).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('uses the customized navigation width for PR file trees and preserves Viewed through expansion', async ({
  page,
}) => {
  const viewed = page.locator('[aria-label="Viewed example.ts"]');

  await button(page, 'Custom width').click();
  await expect(page.locator('.diff-tree-resize')).toBeAttached();
  expect(await rect(page, '.diff-file-tree-pane')).toMatchObject({ width: 300 });
  await button(page, 'Expand PR files').click();
  await expect(
    page.locator('.pull-panel-frame[data-expanded] .expanded-rail-slot .workspace-nav').first(),
  ).toBeAttached();
  expect(await rect(page, '.pull-panel-frame[data-expanded] .sidebar-rail')).toMatchObject({
    x: 0,
    width: 60,
  });
  expect(await rect(page, '.diff-file-tree-pane')).toMatchObject({ x: 60, width: 300 });
  // Its box is the label's, over the visually hidden input.
  await page.locator('label').filter({ has: viewed }).click();
  await button(page, 'Restore PR').click();
  await expect(page.locator('.pull-panel-frame[data-expanded]')).toHaveCount(0);
  await expect(viewed).toBeChecked();
  await expect(rails(page)).toHaveCount(1);
});

test('shows the rail and moves native buttons for an expanded diff above rail-free conversation zen', async ({
  page,
}) => {
  const railWidth = () => rails(page).evaluate((rail) => rail.getBoundingClientRect().width);

  await button(page, 'Conversation zen').click();
  await expect(frameButtons(page)).toHaveAttribute('data-frame-buttons', 'heading');
  expect(await railWidth()).toBe(0);
  await page.locator('[aria-label="View diff"]').click();
  await expect(
    page.locator('.diff-overlay-expanded .expanded-rail-slot .workspace-nav').first(),
  ).toBeAttached();
  await expect(frameButtons(page)).toHaveAttribute('data-frame-buttons', 'rail');
  expect(await rect(page, '.diff-overlay-expanded .sidebar-rail')).toMatchObject({
    x: 0,
    width: 60,
  });
  expect(await headingStart(page)).toBeGreaterThanOrEqual(154);
  await page.locator('[aria-label="Close diff"]').click();
  await expect(frameButtons(page)).toHaveAttribute('data-frame-buttons', 'heading');
  await expect(page.locator('.expanded-rail-slot')).toHaveCount(0);
  expect(await railWidth()).toBe(0);
});

test('keeps the sidebar clear of the Mac window buttons beside its rail, expanded or collapsed', async ({
  page,
}) => {
  const sidebar = page.locator('.desktop-ticket-sidebar');

  // Leaving zen places the buttons again, now that the test watches where they go.
  await button(page, 'Conversation zen').click();
  await button(page, 'Conversation zen').click();
  await expect(frameButtons(page)).toHaveAttribute('data-frame-buttons', 'rail');
  expect(await crowdingFrameButtons(sidebar, 'rail')).toEqual([]);

  await page.locator('.sidebar-rail .sidebar-toggle').click();
  await expect(page.locator('.sidebar[data-collapsed="true"]')).toBeAttached();
  expect(await crowdingFrameButtons(sidebar, 'rail')).toEqual([]);
});

test('retains the mobile file-tree drawer without a desktop rail', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[aria-label="View diff"]').click();
  await expect(page.locator('.diff-overlay-expanded')).toBeAttached();
  await expect(page.locator('.expanded-rail-slot')).toHaveCount(0);
  await page.locator('.diff-overlay-expanded [aria-label="Show file tree"]').click();
  await expect(
    page.locator('.diff-tree-drawer [aria-label="Changed files"]').first(),
  ).toBeAttached();
});

test('shows GitHub repository/PR navigation with scoped local search and filters without extra API reads', async ({
  page,
  requests,
}) => {
  const pulls = page.locator('[aria-label="GitHub pull requests"]');

  await expect(pulls).toContainText('Sidebar fixture PR');
  await expect(pulls).toContainText('example/api');
  await expect(page.locator('[aria-label="Search conversations"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Search GitHub pull requests' }).click();
  await expect(page.locator('input[type=search]')).toBeAttached();
  await page.keyboard.insertText('API');
  await expect(pulls).not.toContainText('Sidebar fixture PR');
  await page.locator('.conversation-filter-trigger').click();
  await expect(page.locator('[role=menu]:focus-within')).toBeAttached();
  await page
    .getByRole('menuitemcheckbox')
    .filter({ hasText: /^Review requests/ })
    .click();
  await expect(pulls).toContainText('Review API fixture');
  await backendCaughtUp(page);
  expect(requests.filter((url) => url.includes('/api/github/'))).toEqual([]);
});
