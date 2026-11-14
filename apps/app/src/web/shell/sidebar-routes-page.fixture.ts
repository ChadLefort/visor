import type { Page } from '@playwright/test';
import { expect, fakeBackend, test as base } from '@visor/testing/browser.fixture';

import { sidebarRoutesBackend } from './sidebar-routes-backend.fixture';
import { expectedRows } from './sidebar-routes-data.fixture';

type SidebarOptions = { width?: number; height?: number };

/**
 * The browser test for the sidebar routes page. `openSidebar` fakes its backend for `query`'s
 * options, like `?archived`, lays the page out at `width` by `height` and opens it on Development.
 */
export const test = base.extend<{
  openSidebar: (
    query?: string,
    options?: SidebarOptions,
  ) => Promise<ReturnType<typeof sidebarRoutesBackend>>;
}>({
  openSidebar: async ({ page, openFixture }, use) => {
    await use(async (query = '', { width = 1100, height = 800 } = {}) => {
      const backend = sidebarRoutesBackend(query);

      await fakeBackend(page, backend.handleRequest);
      await page.setViewportSize({ width, height });
      await openFixture(new URL('./SidebarRoutes.fixture.tsx', import.meta.url), {
        search: query,
      });
      await expect(page.locator('output')).toHaveText('/development');

      return backend;
    });
  },
});

export { expect };

const phone = (page: Page) => (page.viewportSize()?.width ?? 0) <= 760;

/** The sidebar's root: the navigation sheet on phones, the desktop sidebar otherwise. */
export const sidebarRoot = (page: Page) =>
  page.locator(phone(page) ? '.side-sheet-overlay' : '.desktop-ticket-sidebar');

/** Opens the navigation sheet on a phone, once it has finished sliding in; desktops show it. */
export const openNavigation = async (page: Page) => {
  // Navigating closes the sheet, which stays in the page until its exit animation ends.
  await expect(page.locator('.side-sheet-overlay[data-exiting]')).toHaveCount(0);

  if (!phone(page) || (await page.locator('.side-sheet-overlay').count())) return;

  await page.locator('[aria-label="Open navigation"]:visible').click();
  await expect(
    page.locator('.side-sheet-overlay:not([data-entering]) .sidebar-route-content'),
  ).toBeVisible();
};

export const navigate = async (page: Page, label: string, path: string) => {
  await openNavigation(page);
  await sidebarRoot(page).locator(`.workspace-nav[aria-label="${label}"]`).click();
  await expect(page.locator('output')).toHaveText(path);
  await openNavigation(page);
};

/** What the Needs you section shows and how it's laid out, in the sheet or the page. */
export const attention = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector('.side-sheet-overlay') ?? document;
    const nav = root.querySelector<HTMLElement>('[role="grid"][aria-label="Needs you"]');
    const priority = root.querySelector('.sidebar-priority');
    const toggle = priority?.querySelector('button[aria-controls]');

    const route =
      root === document
        ? (document.querySelector('.code-tree-pane .code-tree') ??
          root.querySelector('.sidebar-route-content'))
        : root.querySelector('.sidebar-route-content');

    if (!nav || !priority || !toggle || !route) return 'missing';

    return {
      headings: Array.from(root.querySelectorAll('.ticket-heading-toggle')).filter((button) =>
        button.textContent.includes('Needs you'),
      ).length,
      lists: root.querySelectorAll('[role="grid"][aria-label="Needs you"]').length,
      rows: Array.from(nav.querySelectorAll('.ticket-summary'), (row) => row.textContent),
      more: priority.querySelector('.priority-more')?.textContent ?? '',
      expanded: toggle.getAttribute('aria-expanded'),
      hidden: nav.hidden,
      display: getComputedStyle(nav).display,
      controls: toggle.getAttribute('aria-controls') === nav.id,
      precedesRoute: !!(priority.compareDocumentPosition(route) & Node.DOCUMENT_POSITION_FOLLOWING),
    };
  });

export const expandedAttention = {
  headings: 1,
  lists: 1,
  rows: expectedRows,
  more: '',
  expanded: 'true',
  hidden: false,
  display: 'block',
  controls: true,
  precedesRoute: true,
};

export const showMore = async (page: Page) => {
  const more = sidebarRoot(page).locator('.sidebar-priority .priority-more');

  await more.click();
  await expect(more).toHaveText('Show fewer');
};

/** Saves the page to SIDEBAR_SCREENSHOT_DIR when that's set, to check the look by eye. */
export const capture = async (page: Page, name: string) => {
  const directory = process.env.SIDEBAR_SCREENSHOT_DIR;

  if (directory)
    await page.screenshot({ path: `${directory}/${name}.png`, animations: 'disabled' });
};

export const attentionGeometry = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector('.side-sheet-overlay') ?? document;
    const heading = root.querySelector('.sidebar-priority .ticket-heading');
    const nav = root.querySelector('[role="grid"][aria-label="Needs you"]');
    const box = heading?.getBoundingClientRect();
    let visible = !!box && box.width > 0 && box.height > 0;

    for (let node: Element | null = heading; node; node = node.parentElement) {
      const style = getComputedStyle(node);

      visible &&= style.display !== 'none' && style.visibility !== 'hidden';
    }

    return {
      visible,
      rowVisible: (nav?.getBoundingClientRect().height ?? 0) > 0,
      inCode: !!nav?.closest('.code-tree-pane'),
      total: document.querySelectorAll('[role="grid"][aria-label="Needs you"]').length,
    };
  });
