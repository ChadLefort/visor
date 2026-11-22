import type { Page } from '@playwright/test';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { sidebarRoutesBackend } from '@/web/shell/sidebar-routes-backend.fixture';

// The workspace from a cold load: the sidebar, the top bar and the page hold their places from
// their skeletons to what lands in them, on a device that has seen them once before.

const FIXTURE = new URL('./Workspace.fixture.tsx', import.meta.url);

type Visit = {
  /** Where the workspace opens. */
  at: string;
  /** The backend's options, like `working` or `many`. */
  query?: string;
  held?: Promise<void>;
  linkedHeld?: Promise<void>;
  width?: number;
};

const visit = async (
  page: Page,
  openFixture: OpenFixture,
  { at, query = '', held = Promise.resolve(), linkedHeld, width = 1280 }: Visit,
) => {
  await fakeBackend(page, sidebarRoutesBackend(query, { held, linkedHeld }).handleRequest);
  await page.setViewportSize({ width, height: 800 });
  await openFixture(FIXTURE, { search: `?at=${encodeURIComponent(at)}` });
};

const settled = async (page: Page) => {
  await expect(page.locator('[aria-busy="true"], .bone')).toHaveCount(0);
};

/** Opens the page once with everything answered, so the device remembers how it looked. */
const seen = async (page: Page, openFixture: OpenFixture, options: Visit) => {
  await visit(page, openFixture, options);
  await settled(page);
  // The sidebar remembers its lists a frame after they land.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
};

const PARTS = {
  'side needs': '.desktop-ticket-sidebar .sidebar-priority',
  'side lists': '.desktop-ticket-sidebar .sidebar-route-content',
  'side headings': '.desktop-ticket-sidebar .sidebar-work-list .ticket-heading',
  'top title': '.topbar .breadcrumbs',
  chips: '.topbar .workspace-summary > *',
  topbar: '.topbar',
  run: '.main-content > .active-run',
  greeting: '.new-chat-splash h1',
  intro: '.new-chat-intro',
  composer: '.new-chat .composer',
  edit: '.project-edit > *, .project-edit form > *',
};

type Boxes = Record<string, number[][]>;

// Every visible part's place and size, to the pixel.
const boxes = (page: Page): Promise<Boxes> =>
  page.evaluate(
    (parts) =>
      Object.fromEntries(
        Object.entries(parts).map(([name, selector]) => [
          name,
          [...document.querySelectorAll(selector)]
            .filter((element) => element.getClientRects().length > 0)
            .map((element) => {
              const { left, top, width, height } = element.getBoundingClientRect();

              return [left, top, width, height].map(Math.round);
            }),
        ]),
      ),
    PARTS,
  );

// The rows Needs you and the lists under it show: their bones while loading, their rows once loaded.
const rows = (page: Page) =>
  page.evaluate(() =>
    ['.sidebar-priority', '.sidebar-route-content'].map((selector) => {
      const root = document.querySelector(`.desktop-ticket-sidebar ${selector}`);

      return [...(root?.querySelectorAll('.ticket-item, .project-row') ?? [])].filter(
        (row) => row.getClientRects().length > 0 && !row.closest('.ticket-item .ticket-item'),
      ).length;
    }),
  );

const gate = () => Promise.withResolvers<void>();

// The same parts in the same places, to within a pixel of rounding, as the bench allows.
const expectSame = (actual: Boxes, expected: Boxes) => {
  expect(Object.keys(actual)).toEqual(Object.keys(expected));

  for (const [name, list] of Object.entries(expected)) {
    const found = actual[name] ?? [];

    expect(found.length, name).toBe(list.length);
    list.forEach((box, index) =>
      box.forEach((side, at) =>
        expect(Math.abs((found[index]?.[at] ?? Infinity) - side), name).toBeLessThanOrEqual(1),
      ),
    );
  }
};

for (const query of ['', 'working', 'many'])
  test(`the sidebar's skeleton is the sidebar it becomes, rows and all, with ${query || 'nothing working and a short Needs you'}`, async ({
    page,
    openFixture,
  }) => {
    const dashboard = gate();

    try {
      await seen(page, openFixture, { at: '/chat', query });

      const expected = { boxes: await boxes(page), rows: await rows(page) };

      await visit(page, openFixture, { at: '/chat', query, held: dashboard.promise });
      await expect(page.locator('.sidebar-priority [aria-busy="true"]').first()).toBeAttached();
      await expect(
        page.locator('.sidebar-route-content [aria-busy="true"]').first(),
      ).toBeAttached();

      const loading = await boxes(page);

      expect(await rows(page)).toEqual(expected.rows);
      dashboard.resolve();
      await settled(page);
      expectSame(await boxes(page), loading);
      expectSame(
        { head: loading['side headings'] ?? [] },
        { head: expected.boxes['side headings'] ?? [] },
      );
    } finally {
      dashboard.resolve();
    }
  });

for (const first of ['dashboard', 'linked'] as const)
  test(`Needs you holds its height while its reads land, the ${first === 'dashboard' ? 'dashboard' : 'linked instances'} first`, async ({
    page,
    openFixture,
  }) => {
    const reads = { dashboard: gate(), linked: gate() };

    try {
      await seen(page, openFixture, { at: '/calendar' });

      await visit(page, openFixture, {
        at: '/calendar',
        held: reads.dashboard.promise,
        linkedHeld: reads.linked.promise,
      });
      await expect(page.locator('.sidebar-priority [aria-busy="true"]')).toBeAttached();

      const loading = await boxes(page);

      const landed = page.waitForResponse(
        first === 'dashboard' ? '**/api/dashboard' : '**/api/link/now',
      );

      reads[first].resolve();
      await landed;

      // Needs you is asked once the dashboard is here. The server answers with this instance's rows
      // while the linked instances are still read, and bones hold the rest's places.
      if (first === 'dashboard') {
        await expect(page.locator('.sidebar-priority [role="row"]').first()).toBeAttached();
      } else {
        // The linked instances alone land no rows; two frames give the page time to draw them.
        await page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        await expect(page.locator('.sidebar-priority [role="row"]')).toHaveCount(0);
      }

      await expect(page.locator('.sidebar-priority [aria-busy="true"]')).toBeAttached();
      expectSame(await boxes(page), loading);

      reads[first === 'dashboard' ? 'linked' : 'dashboard'].resolve();
      await settled(page);
      expectSame(await boxes(page), loading);
      await expect(page.locator('.sidebar-priority [role="row"]')).toHaveCount(6);
    } finally {
      reads.dashboard.resolve();
      reads.linked.resolve();
    }
  });

test("a sidebar never seen here draws no Working, and remembers the lists once they've landed", async ({
  page,
  openFixture,
}) => {
  const dashboard = gate();

  try {
    await visit(page, openFixture, { at: '/chat', query: 'working', held: dashboard.promise });
    await expect(page.locator('.sidebar-route-content [aria-busy="true"]')).toBeAttached();
    await expect(page.locator('.sidebar-route-content .ticket-heading')).toHaveText(['Recent']);
    dashboard.resolve();
    await settled(page);
    await expect(page.locator('.sidebar-route-content .ticket-heading-toggle').first()).toHaveText(
      /^Working/,
    );
  } finally {
    dashboard.resolve();
  }
});

for (const width of [1280, 390])
  test(`Development with nothing open shows the newest ticket's run on its way, not a blank page, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const dashboard = gate();

    try {
      await seen(page, openFixture, { at: '/development', width });
      await visit(page, openFixture, { at: '/development', held: dashboard.promise, width });
      await expect(
        page.locator('.main-content > .active-run [data-conversation-skeleton]'),
      ).toBeVisible();
      // A phone gives the top bar's place to the run's own heading, from the skeleton on.
      await expect(page.locator('.topbar')).toBeVisible({ visible: width > 760 });

      const loading = await boxes(page);

      dashboard.resolve();
      await expect(page.locator('[data-conversation-skeleton]')).toHaveCount(0);
      await expect(page.locator('.main-content > .active-run')).toBeVisible();

      // The fixture's run has no conversation to load, so on a phone the top bar comes back, as it
      // doesn't for a real one; the demo's bench measures that.
      if (width <= 760) return;

      const loaded = await boxes(page);

      expectSame(
        { run: loaded.run ?? [], needs: loaded['side needs'] ?? [] },
        { run: loading.run ?? [], needs: loading['side needs'] ?? [] },
      );
    } finally {
      dashboard.resolve();
    }
  });

const PROJECT = '/fixture/bookshop';

for (const page of [
  { name: 'new chat', at: `/projects?project=${encodeURIComponent(PROJECT)}`, ready: '.new-chat' },
  {
    name: 'edit page',
    at: `/projects/edit?project=${encodeURIComponent(PROJECT)}`,
    ready: '.project-edit',
  },
])
  test(`a project's ${page.name} and the top bar's project hold still while the dashboard names it`, async ({
    page: tab,
    openFixture,
  }) => {
    const dashboard = gate();

    try {
      await seen(tab, openFixture, { at: page.at, query: 'working' });
      await visit(tab, openFixture, { at: page.at, query: 'working', held: dashboard.promise });
      await expect(tab.locator(page.ready)).toBeVisible();
      await expect(tab.locator('.topbar-project-bone')).toBeVisible();
      // The Projects list's skeleton never stands in for the project's own page.
      await expect(tab.locator('.project-card')).toHaveCount(0);
      await tab.evaluate(() => document.fonts.ready.then(() => undefined));

      const loading = await boxes(tab);

      dashboard.resolve();
      await settled(tab);
      await expect(tab.locator('.topbar-project')).toBeVisible();
      expectSame(await boxes(tab), loading);
    } finally {
      dashboard.resolve();
    }
  });
