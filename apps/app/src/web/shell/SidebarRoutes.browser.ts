import type { Page } from '@playwright/test';

import {
  attention,
  attentionGeometry,
  capture,
  expandedAttention,
  expect,
  navigate,
  openNavigation,
  showMore,
  sidebarRoot,
  test,
} from './sidebar-routes-page.fixture';

// What the sidebar shows and opens is in SidebarRoutes.test.tsx; this is where it sits on each page,
// how it fits phone sheets, and that its collapse outlasts a reload.

const NEEDS_YOU = '[role="grid"][aria-label="Needs you"]';

const assertRoutes = async (page: Page) => {
  for (const [label, path] of [
    ['Chats', '/chat'],
    ['Jira', '/jira'],
    ['Todos', '/todos'],
    ['Calendar', '/calendar'],
    ['Bot', '/bot'],
    ['Projects', '/projects'],
    ['GitHub', '/github'],
    ['Usage', '/usage'],
    ['Development', '/development'],
  ]) {
    await navigate(page, label, path);
    expect(await attention(page)).toEqual(expandedAttention);
    expect(await attentionGeometry(page)).toMatchObject({
      visible: true,
      rowVisible: true,
      total: 1,
    });
  }
};

const collapsed = {
  ...expandedAttention,
  more: '',
  expanded: 'false',
  hidden: true,
  display: 'none',
};

const assertCollapse = async (page: Page) => {
  await page.locator('.sidebar-priority button').first().focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(NEEDS_YOU)).toHaveJSProperty('hidden', true);

  for (const [label, path] of [
    ['Jira', '/jira'],
    ['Code', '/code'],
    ['Calendar', '/calendar'],
    ['Chats', '/chat'],
  ]) {
    await navigate(page, label, path);
    expect(await attention(page)).toEqual(collapsed);
  }

  await page.reload();
  await expect(page.locator('output')).toHaveText('/development');
  await expect(page.locator(NEEDS_YOU)).toHaveJSProperty('hidden', true);
  expect(await attention(page)).toEqual(collapsed);
};

const workList = (page: Page) => page.locator('.side-sheet-overlay .sidebar-work-list');

const assertNarrowAttention = async (page: Page) => {
  await navigate(page, 'Jira', '/jira');
  expect(await page.evaluate(() => innerWidth)).toBe(390);
  expect(await attention(page)).toMatchObject({ more: 'Show 26 more' });
  await showMore(page);
  expect(
    await workList(page).evaluate((list) => {
      const priority = list.querySelector('.sidebar-priority');
      const search = list.querySelector('.sidebar-instance .sidebar-search');

      return (
        !!priority &&
        !!search &&
        list.scrollHeight > list.clientHeight &&
        priority.scrollHeight === priority.clientHeight &&
        search.getBoundingClientRect().bottom <= priority.getBoundingClientRect().top &&
        document.documentElement.scrollWidth <= innerWidth
      );
    }),
  ).toBe(true);
  await workList(page).evaluate((list) => {
    list.scrollTop = 10000;
  });
  expect(await workList(page).evaluate((list) => list.scrollTop > 0)).toBe(true);
  await workList(page).evaluate((list) => {
    list.scrollTop = 0;
  });
  await page.locator('.side-sheet-overlay .sidebar-priority button').first().click();
  await expect(page.locator(`.side-sheet-overlay ${NEEDS_YOU}`)).toHaveCSS('display', 'none');
  await navigate(page, 'Development', '/development');
  expect(await attention(page)).toMatchObject({ hidden: true, expanded: 'false', display: 'none' });
};

const assertEmptyNavigation = async (page: Page) => {
  await page.goto('/?empty');
  await expect(page.locator('output')).toHaveText('/development');

  for (const [label, path] of [
    ['Jira', '/jira'],
    ['Development', '/development'],
    ['Chats', '/chat'],
  ]) {
    await navigate(page, label, path);
    await expect(page.locator(NEEDS_YOU)).toHaveCount(0);
    await expect(page.locator('.side-sheet-overlay .sidebar-priority')).toHaveCSS(
      'display',
      'none',
    );
    expect(await workList(page).evaluate((list) => list.getBoundingClientRect().height > 200)).toBe(
      true,
    );
  }
};

test('keeps one visible shared attention section and its collapse state across sidebar routes', async ({
  page,
  openSidebar,
}) => {
  await openSidebar();
  await assertRoutes(page);
  await assertCollapse(page);
});

test('scrolls long attention lists with the rest of mobile navigation sheets and leaves empty sidebars usable', async ({
  page,
  openSidebar,
}) => {
  await openSidebar('?many', { width: 390, height: 600 });
  await openNavigation(page);
  await assertNarrowAttention(page);
  await assertEmptyNavigation(page);
});

for (const [width, theme] of [
  [390, 'dark'],
  [390, 'light'],
  [1280, 'light'],
] as const)
  test(`fits Needs you rows at ${width}px in the ${theme} theme`, async ({ page, openSidebar }) => {
    await openSidebar(`?handoffs&theme=${theme}`, { width, height: 900 });
    await openNavigation(page);
    await showMore(page);

    const rows = sidebarRoot(page).locator('.needs-you-item');

    await expect(rows).toHaveCount(5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(
      await rows.evaluateAll((items) =>
        items.every((row) => row.scrollWidth <= row.clientWidth + 1),
      ),
    ).toBe(true);
    await sidebarRoot(page).locator('.priority-more').scrollIntoViewIfNeeded();
    await capture(page, `needs-you-${width}-${theme}`);
  });

// Where every row of the phone sheet's lists sits against the column, and what a project's buttons
// measure.
const crowdedLayout = (page: Page) =>
  workList(page).evaluate((list) => {
    const column = list.getBoundingClientRect();
    const right = column.left + list.clientLeft + list.clientWidth;
    const width = (element: Element) => element.getBoundingClientRect().width;

    const rows = [
      ...list.querySelectorAll('.project-row, .ticket-item, .ticket-heading, .sidebar-instance'),
    ];

    const buttons = [...list.querySelectorAll('.project-row > .project-new')].map((button) => {
      const box = button.getBoundingClientRect();

      return {
        name: button.getAttribute('aria-label'),
        inside: box.left >= column.left && box.right <= right + 0.5,
        width: Math.round(box.width),
        height: Math.round(box.height),
      };
    });

    return {
      sideways: list.scrollWidth - list.clientWidth,
      page: document.documentElement.scrollWidth - innerWidth,
      outside: rows
        .filter((row) => width(row) > 0 && row.getBoundingClientRect().right > right + 0.5)
        .map((row) => row.textContent.slice(0, 40)),
      projects: list.querySelectorAll('.project-row').length,
      buttons,
    };
  });

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const width of [390, 320])
    test(`fits every sidebar row at ${width}px without scrolling sideways`, async ({
      page,
      openSidebar,
    }) => {
      await openSidebar('?crowded', { width, height: 1600 });
      await navigate(page, 'Projects', '/projects');
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const archived = sidebarRoot(page).locator('.ticket-heading-toggle', { hasText: 'Archived' });

      await archived.click();
      await expect(archived).toHaveAttribute('aria-expanded', 'true');

      await capture(page, `crowded-${width}`);

      const measured = await crowdedLayout(page);

      expect(measured).toMatchObject({ sideways: 0, page: 0, outside: [], projects: 6 });
      expect(measured.buttons).toHaveLength(11);

      for (const button of measured.buttons) {
        expect(button).toMatchObject({ inside: true });
        expect(button.width).toBeGreaterThanOrEqual(44);
        expect(button.height).toBeGreaterThanOrEqual(44);
      }

      // An open project lists its running chats, so only a folded one counts them.
      const project = sidebarRoot(page).locator(
        '.project-group[aria-label="lantern-archive-sweeper"]',
      );

      await project.locator('.project-name').first().click();

      const lantern = project.locator('.project-working');

      await expect(lantern).toBeVisible();
      await expect(lantern.getByText('12 chats working')).toBeAttached();
      // On a phone the count drops its word; screen readers still hear all of it.
      expect(
        await lantern.evaluate((pill: HTMLElement) =>
          [...pill.querySelectorAll<HTMLElement>(':scope > [aria-hidden]')]
            .map((part) => part.innerText)
            .join('')
            .trim(),
        ),
      ).toBe('12');
    });
});
