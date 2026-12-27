import type { Locator, Page } from '@playwright/test';
import {
  backendCaughtUp,
  expect,
  fakeBackend,
  test as base,
} from '@visor/testing/browser/browser.fixture';

import { crowdingFrameButtons } from '~/desktop/frame-buttons.fixture';

const test = base.extend<{ requests: string[] }>({
  requests: [
    async ({ page, openFixture }, use) => {
      const requests: string[] = [];
      const viewed = new Set<string>();

      await fakeBackend(page, async (request) => {
        if (new URL(request.url).pathname.endsWith('/viewed')) {
          if (request.method === 'GET') return Response.json({ paths: [...viewed] });

          const { path, viewed: on } = (await request.json()) as { path: string; viewed: boolean };

          if (on) viewed.add(path);
          else viewed.delete(path);

          return Response.json({ ok: true });
        }

        requests.push(request.url);

        return Response.json({ error: 'Not in this fixture.' }, { status: 404 });
      });
      await openFixture(new URL('./ExpandedNavigation.fixture.tsx', import.meta.url));
      await expect(page.locator('[aria-label="Git"]')).toBeAttached();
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

const headingStart = (page: Page) =>
  page
    .locator('.diff-heading')
    .evaluate(
      (heading) =>
        heading.getBoundingClientRect().x +
        Number.parseFloat(getComputedStyle(heading).paddingLeft),
    );

const button = (page: Page, text: string) => page.getByRole('button', { name: text, exact: true });
const rails = (page: Page) => page.locator('.sidebar-rail');
const frameButtons = (page: Page) => page.locator('html');

test('keeps the single rail interactive inside an expanded diff modal and closes it on navigation', async ({
  page,
}) => {
  await page.locator('[aria-label="Git"]').click();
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

const strength = (region: Locator) =>
  region.evaluate((element) => {
    let value = 1;

    for (let node: Element | null = element; node; node = node.parentElement) {
      value *= Number(getComputedStyle(node).opacity);
    }

    return value;
  });

test("moves between an expanded PR's panes with Ctrl+H and Ctrl+L, never into the sidebar beneath", async ({
  page,
}) => {
  await page.evaluate('window.setVimMode(true)');
  await button(page, 'Expand PR files').click();

  const pull = page.locator('.pull-panel-frame[data-expanded]');
  const tree = pull.locator('.diff-file-tree-pane');
  const fold = pull.getByRole('button', { name: 'Collapse example.ts' });
  const sidebar = page.locator('.desktop-ticket-sidebar');

  await expect(sidebar).toHaveJSProperty('inert', true);

  const hit = () =>
    tree.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const found = document.elementFromPoint(x + width / 2, y + height / 2);

      return {
        tree: element.contains(found),
        sidebar: Boolean(found?.closest('.desktop-ticket-sidebar')),
      };
    });

  await expect.poll(hit).toEqual({ tree: true, sidebar: false });

  await fold.focus();
  await page.keyboard.press('Control+h');
  await expect(pull.locator('.diff-file-tree-pane:focus-within')).toBeAttached();
  await expect(sidebar.locator(':focus')).toHaveCount(0);
  expect(await strength(pull)).toBe(1);
  expect(await strength(tree)).toBe(1);
  await expect.poll(() => strength(pull.locator('.diff-review-preview'))).toBeLessThan(0.75);
  await page.keyboard.press('Control+l');
  await expect(fold).toBeFocused();

  await pull.getByRole('button', { name: 'Hide file tree' }).click();
  await expect(tree).toHaveCount(0);
  await fold.focus();
  await expect(fold).toBeFocused();
  await page.keyboard.press('Control+h');
  await expect(pull.locator('.sidebar-rail:focus-within')).toBeAttached();
  await expect(sidebar.locator(':focus')).toHaveCount(0);
  expect(await strength(pull)).toBe(1);

  await button(page, 'Restore PR').click();
  await expect(sidebar).toHaveJSProperty('inert', false);
});

test('scrolls the diff with j and Ctrl+D after its header button is clicked', async ({ page }) => {
  const preview = page.locator('.diff-overlay .diff-preview');
  const scrollTop = () => preview.evaluate((element) => element.scrollTop);

  await page.locator('[aria-label="Git"]').click();
  await expect(preview).toBeAttached();
  await preview.evaluate((element) => {
    if (!(element instanceof HTMLElement)) return;

    element.style.height = '10px';
    element.style.flex = 'none';
  });
  await page.locator('[aria-label="Restore Git size"]').click();
  await expect(page.locator('[aria-label="Expand Git"]')).toBeAttached();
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

test("a tool's full-screen output opens over a full-screen terminal", async ({ page }) => {
  await button(page, 'Full screen terminal').click();
  await button(page, 'Full screen').click();

  await expect(page.getByRole('dialog', { name: 'Read package.json' })).toBeVisible();

  const terminal = page.locator('.terminal-panel[data-full]');
  const seen = await page.screenshot({ animations: 'disabled' });

  await terminal.evaluate((panel) => panel.style.setProperty('visibility', 'hidden'));
  expect(seen.equals(await page.screenshot({ animations: 'disabled' }))).toBe(true);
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
  await page.locator('[aria-label="Git"]').click();
  await expect(
    page.locator('.diff-overlay-expanded .expanded-rail-slot .workspace-nav').first(),
  ).toBeAttached();
  await expect(frameButtons(page)).toHaveAttribute('data-frame-buttons', 'rail');
  expect(await rect(page, '.diff-overlay-expanded .sidebar-rail')).toMatchObject({
    x: 0,
    width: 60,
  });
  expect(await headingStart(page)).toBeGreaterThanOrEqual(154);
  await page.locator('[aria-label="Close Git"]').click();
  await expect(frameButtons(page)).toHaveAttribute('data-frame-buttons', 'heading');
  await expect(page.locator('.expanded-rail-slot')).toHaveCount(0);
  expect(await railWidth()).toBe(0);
});

test('keeps the sidebar clear of the Mac window buttons beside its rail, expanded or collapsed', async ({
  page,
}) => {
  const sidebar = page.locator('.desktop-ticket-sidebar');

  await button(page, 'Conversation zen').click();
  await button(page, 'Conversation zen').click();
  await expect(frameButtons(page)).toHaveAttribute('data-frame-buttons', 'rail');
  expect(await crowdingFrameButtons(sidebar, 'rail')).toEqual([]);

  await page.locator('.sidebar-rail .sidebar-toggle').click();
  await expect(page.locator('.sidebar[data-collapsed="true"]')).toBeAttached();
  await expect.poll(() => crowdingFrameButtons(sidebar, 'rail')).toEqual([]);
});

test('retains the mobile file-tree drawer without a desktop rail', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[aria-label="Git"]').click();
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
  await page.locator('.conversation-filter-trigger').click();
  await expect(page.locator('[role=menu]:focus-within')).toBeAttached();
  await page
    .getByRole('menuitemcheckbox')
    .filter({ hasText: /^Review requests/ })
    .click();
  await page.keyboard.press('Escape');
  await expect(pulls).not.toContainText('Sidebar fixture PR');
  await page.getByRole('button', { name: 'Search GitHub pull requests' }).click();
  await expect(page.locator('input[type=search]')).toBeAttached();
  await page.keyboard.insertText('API');
  await expect(pulls).toContainText('Review API fixture');
  await backendCaughtUp(page);
  expect(requests.filter((url) => url.includes('/api/github/'))).toEqual([]);
});

test('on a phone the Git window fills the screen and keeps its close button in view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[aria-label="Git"]').click();
  await expect(page.locator('.diff-overlay-expanded')).toBeAttached();
  await expect(page.locator('[aria-label="Restore Git size"]')).toHaveCount(0);
  await expect(page.locator('[aria-label="Close Git"]')).toBeInViewport({ ratio: 1 });
  await page.locator('[aria-label="Close Git"]').click();
  await expect(page.locator('.diff-overlay')).toHaveCount(0);
});

test('keeps the sidebar toggle in the artifact viewer rail to hide and show the list with Vim dimming', async ({
  page,
}) => {
  await page.evaluate('window.setVimMode(true)');
  await button(page, 'Open artifacts').click();

  const viewer = page.getByRole('dialog', { name: 'Trip prep' });
  const rail = viewer.locator('.expanded-rail-slot .sidebar-rail');
  const toggle = rail.locator('.sidebar-toggle');
  const list = viewer.getByRole('navigation', { name: 'Artifacts' });
  const toolbar = viewer.locator('.artifact-toolbar');
  const documentPane = viewer.locator('.artifact-document');
  const sidebar = page.locator('.desktop-ticket-sidebar');

  await expect(
    viewer.getByRole('heading', { name: 'Trip prep', level: 1, exact: true }),
  ).toBeVisible();
  await expect(sidebar).toHaveJSProperty('inert', true);
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-label', 'Collapse sidebar');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(await crowdingFrameButtons(rail, 'rail')).toEqual([]);
  expect(await crowdingFrameButtons(list, 'rail')).toEqual([]);
  expect(await crowdingFrameButtons(toolbar, 'rail')).toEqual([]);

  await page.keyboard.press('Control+h');
  await expect(list.locator(':focus')).toHaveCount(1);
  await expect.poll(() => strength(documentPane)).toBeLessThan(0.75);
  await expect.poll(() => strength(rail)).toBeLessThan(0.75);

  await page.keyboard.press('Control+h');
  await expect(rail.locator(':focus')).toHaveCount(1);
  expect(await strength(rail)).toBe(1);
  await expect.poll(() => strength(list)).toBeLessThan(0.75);
  await expect.poll(() => strength(documentPane)).toBeLessThan(0.75);
  await expect(sidebar.locator(':focus')).toHaveCount(0);

  await toggle.click();
  await expect(list).toHaveCount(0);
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-label', 'Show sidebar');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(await crowdingFrameButtons(rail, 'rail')).toEqual([]);
  expect(await crowdingFrameButtons(toolbar, 'rail')).toEqual([]);

  await page.keyboard.press('Control+l');
  await expect(documentPane).toBeFocused();
  await expect.poll(() => strength(rail)).toBeLessThan(0.75);

  await toggle.click();
  await expect(list).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-label', 'Collapse sidebar');

  await viewer.getByRole('button', { name: 'Close artifact' }).click();
  await expect(viewer).toHaveCount(0);

  await button(page, 'Open one artifact').click();
  await expect(viewer.locator('.expanded-rail-slot .sidebar-toggle')).toBeHidden();
  await viewer.getByRole('button', { name: 'Close artifact' }).click();
});
