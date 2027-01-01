import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import { Hono } from 'hono';

import { createDemoBeszel } from '~/demo/beszel';
import type { DemoBeszelOptions } from '~/demo/beszel';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { createBeszelRoutes } from '~/server/beszel/route';
import { openBeszel } from '~/server/beszel/service';
import { createMemorySecretRows } from '~/server/database/secret-rows';

type Open = (entry: URL, options?: { search?: string }) => Promise<void>;

const { credentials, tokenExpiring } = createDemoBeszel();

const openServers = async (
  page: Page,
  openFixture: Open,
  route: string,
  {
    vim = false,
    change,
    systems,
    token = credentials.token,
    held,
    now = Date.now,
  }: {
    held?: Promise<void>;
    vim?: boolean;
    change?: (hub: ReturnType<typeof createDemoBeszel>) => void;
    systems?: DemoBeszelOptions['systems'];
    token?: string;
    now?: () => number;
  } = {},
) => {
  const hub = createDemoBeszel({ now, ...(systems ? { systems } : {}) });

  change?.(hub);

  const beszel = openBeszel({ row: createMemorySecretRows()('beszel'), fetch: hub.fetch, now });

  await beszel.save({ url: credentials.url, token });

  const api = new Hono<ApiEnv>().basePath('/api').route('/', createBeszelRoutes(beszel));

  await fakeBackend(page, async (request) => {
    await held;

    return api.fetch(request);
  });
  await openFixture(new URL('./Servers.fixture.tsx', import.meta.url), {
    search: `?route=${encodeURIComponent(route)}${vim ? '&vim' : ''}`,
  });

  return { hub, beszel };
};

const location = (page: Page) =>
  page.evaluate(() => {
    const router = Reflect.get(window, 'serversRouter') as {
      state: { location: { href: string } };
    };

    return router.state.location.href;
  });

test('every system is a card with its CPU, memory and disk, and opens its own page', async ({
  page,
  openFixture,
}) => {
  await openServers(page, openFixture, '/servers/');

  const cards = page.locator('.server-card');

  await expect(cards).toHaveCount(5);
  await expect(page.getByText('5 systems from Beszel')).toBeVisible();
  await expect(page.getByRole('link', { name: 'atlas, Up 12 days' })).toBeVisible();
  await expect(page.locator('.servers-notice')).toContainText(
    "atlas's disk is 81% full: 206 of 254 GB.",
  );

  const atlas = page.getByRole('link', { name: 'atlas, Up 12 days' });

  await expect(atlas.getByRole('meter', { name: 'Disk' })).toHaveAttribute(
    'aria-valuetext',
    '81%, 206 of 254 GB',
  );
  await expect(atlas.locator('.server-meter').nth(2)).toHaveAttribute('data-tone', 'warning');

  await page.locator('.segment', { hasText: '1 week' }).click();
  await expect.poll(() => location(page)).toBe('/servers?range=1w');
  await expect(atlas.getByText('CPU, last week')).toBeVisible();

  await atlas.click();
  await expect(page.getByRole('heading', { level: 1, name: 'atlas' })).toBeVisible();
  await expect(page.getByRole('radio', { name: '1 hour' })).toBeChecked();
});

test('the overview comes back at the range last picked there, after a reload too', async ({
  page,
  openFixture,
}) => {
  await openServers(page, openFixture, '/servers/');
  await page.locator('.segment', { hasText: '24 hours' }).click();
  await expect.poll(() => location(page)).toBe('/servers?range=24h');

  await page.getByRole('link', { name: 'atlas, Up 12 days' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'atlas' })).toBeVisible();
  await page.getByRole('link', { name: 'Servers' }).click();
  await expect.poll(() => location(page)).toBe('/servers?range=24h');
  await expect(page.getByRole('radio', { name: '24 hours' })).toBeChecked();

  await page.reload();
  await expect(page.getByRole('radio', { name: '24 hours' })).toBeChecked();
  await expect.poll(() => location(page)).toBe('/servers?range=24h');
});

test('every server opens at the range last picked on any server, after a reload too', async ({
  page,
  openFixture,
}) => {
  await openServers(page, openFixture, '/servers/at1as0000000002');
  await expect(page.getByRole('heading', { level: 1, name: 'atlas' })).toBeVisible();
  await page.locator('.segment', { hasText: '24 hours' }).click();
  await expect.poll(() => location(page)).toBe('/servers/at1as0000000002?range=24h');

  await page.getByRole('link', { name: 'Servers' }).click();
  await expect(page.getByRole('radio', { name: '1 hour' })).toBeChecked();
  await page.getByRole('link', { name: /^GLaDOS/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'GLaDOS' })).toBeVisible();
  await expect(page.getByRole('radio', { name: '24 hours' })).toBeChecked();
  await expect.poll(() => location(page)).toMatch(/\?range=24h$/);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'atlas' })).toBeVisible();
  await expect(page.getByRole('radio', { name: '24 hours' })).toBeChecked();

  await page.locator('.segment', { hasText: '1 hour' }).click();
  await expect.poll(() => location(page)).toBe('/servers/at1as0000000002');
  await page.reload();
  await expect(page.getByRole('radio', { name: '1 hour' })).toBeChecked();
});

test("a token Beszel won't take, with nothing read before, says why rather than to connect", async ({
  page,
  openFixture,
}) => {
  await openServers(page, openFixture, '/servers/', { token: tokenExpiring(1_700_000_000) });

  await expect(page.getByRole('heading', { name: "Visor can't read Beszel" })).toBeVisible();
  await expect(page.getByText(/API token expired on 2023-11-14/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect Beszel' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Check Beszel' })).toBeVisible();
});

test('a connected Beszel with no systems says so, and links to Beszel', async ({
  page,
  openFixture,
}) => {
  await openServers(page, openFixture, '/servers/', { systems: [] });

  await expect(page.getByRole('heading', { name: 'No systems yet' })).toBeVisible();
  await expect(page.getByText('Connect Beszel')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open Beszel' })).toHaveCount(2);
});

test('a server down says so on its card and above the cards', async ({ page, openFixture }) => {
  await openServers(page, openFixture, '/servers/', {
    change: (hub) => {
      hub.system('Core-Zero').status = 'down';
    },
  });

  await expect(page.getByRole('link', { name: 'Core-Zero, Down' })).toHaveAttribute(
    'data-status',
    'down',
  );
  await expect(page.locator('.servers-notice')).toContainText('Core-Zero is down.');
});

test('a server’s page charts the range and lists its busiest containers', async ({
  page,
  openFixture,
}) => {
  await openServers(page, openFixture, '/servers/at1as0000000002');

  await expect(page.getByRole('heading', { level: 1, name: 'atlas' })).toBeVisible();
  await expect(
    page.getByText('Ubuntu 24.04.3 LTS · 4 cores · 16 GB · Beszel agent 0.21.1'),
  ).toBeVisible();

  for (const title of ['CPU', 'Memory', 'Network', 'Disk I/O']) {
    await expect(page.getByRole('heading', { level: 2, name: title, exact: true })).toBeVisible();
  }

  await expect(page.getByRole('list', { name: 'CPU series' })).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Network series' })).toContainText('Received');

  const rows = page.locator('.server-table tbody tr');

  await expect(rows).toHaveCount(8);
  await expect(rows.first()).toContainText('immich-machine-learning');
  await page.getByRole('button', { name: 'Show all 9' }).click();
  await expect(rows).toHaveCount(9);

  await page.locator('.server-plot').first().hover();
  await expect(page.locator('.ts-chart-tooltip')).toContainText('%');

  await page.locator('.segment', { hasText: '30 days' }).click();
  await expect.poll(() => location(page)).toBe('/servers/at1as0000000002?range=30d');
});

test('many thermal sensors collapse into hardware zones inside Temperature with an expandable full list', async ({
  page,
  openFixture,
}) => {
  await openServers(page, openFixture, '/servers/at1as0000000002', {
    change: (hub) => {
      hub.system('atlas').sensors = {
        'PMU tcal': 52,
        'PMU tdie0': 34,
        'PMU tdie1': 72,
        'PMU TP1g': 35,
        'PMU TP2g': 35,
        'PMU TP0s': 34,
        'PMU tdev1': 27,
        'PMU tdev8': 88,
        'NAND CH0 temp': 26,
        'gas gauge battery': 24,
      };
    },
  });

  await expect(page.getByRole('heading', { level: 1, name: 'atlas' })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Now' }).locator('.server-thermal-zone'),
  ).toHaveCount(0);

  const zones = page.getByRole('group', { name: 'Thermal zones' });

  const zone = (name: string) =>
    zones.locator('.server-thermal-zone', { has: page.getByRole('meter', { name, exact: true }) });

  await expect(zones.getByRole('meter', { name: 'CPU Die' })).toBeVisible();
  await expect(zone('Board PMU')).toHaveAttribute('data-tone', 'danger');
  await expect(zone('CPU Die')).toHaveAttribute('data-tone', 'warning');
  await expect(zone('SSD')).toHaveAttribute('data-tone', 'normal');
  await expect(zones.getByText('PMU tcal')).toHaveCount(0);

  const toggle = page.getByRole('button', { name: 'All 10 sensors' });

  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(
    page.getByRole('list', { name: 'All temperature sensors' }).locator('li'),
  ).toHaveCount(10);
  await expect(
    page.getByRole('list', { name: 'All temperature sensors' }).getByText('PMU tcal'),
  ).toBeVisible();
});

test('Vim reaches the page bar and the cards, and j and k move through them', async ({
  page,
  openFixture,
}) => {
  await openServers(page, openFixture, '/servers/', { vim: true });
  await expect(page.locator('.server-card')).toHaveCount(5);
  await page.locator('#topbar-button').focus();

  await page.keyboard.press('Control+j');
  await expect(page.locator('.page-bar :focus')).toHaveCount(1);
  await page.keyboard.press('Control+j');
  await expect(page.getByRole('link', { name: 'Open atlas' })).toBeFocused();
  await page.keyboard.press('Control+j');
  await expect(page.getByRole('link', { name: 'GLaDOS, Up 41 days' })).toBeFocused();
  await page.keyboard.press('j');
  await expect(page.getByRole('link', { name: 'atlas, Up 12 days' })).toBeFocused();
  await page.keyboard.press('k');
  await expect(page.getByRole('link', { name: 'GLaDOS, Up 41 days' })).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('link', { name: 'Open atlas' })).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(page.locator('.page-bar :focus')).toHaveCount(1);
});

test("Vim reaches a server page's back link, range and containers", async ({
  page,
  openFixture,
}) => {
  await openServers(page, openFixture, '/servers/at1as0000000002', { vim: true });
  await expect(page.getByRole('heading', { level: 1, name: 'atlas' })).toBeVisible();
  await page.locator('#topbar-button').focus();

  const back = page
    .getByRole('navigation', { name: 'Breadcrumbs' })
    .getByRole('link', { name: 'Servers' });

  await page.keyboard.press('Control+j');
  await expect(back).toBeFocused();
  await page.keyboard.press('Control+j');
  await expect(page.getByRole('radio', { name: '1 hour' })).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(back).toBeFocused();
  await page.keyboard.press('Control+j');
  await page.keyboard.press('l');
  await expect(page.getByRole('radio', { name: '12 hours' })).toBeFocused();

  const chart = page.locator('.server-charts :focus');

  await page.keyboard.press('Control+j');
  await expect(chart).toHaveAccessibleName(/^Memory in use/);
  await page.keyboard.press('Control+j');
  await expect(chart).toHaveAccessibleName(/^Disk over/);
  await page.keyboard.press('Control+j');
  await expect(chart).toHaveAccessibleName(/^Temperature over/);
  await page.keyboard.press('Control+j');
  await expect(page.locator('.server-container-charts :focus')).toHaveAccessibleName(
    /^Top containers/,
  );
  await page.keyboard.press('Control+j');
  await expect(page.getByRole('region', { name: 'Containers' }).locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Control+k');
  await expect(page.locator('.server-container-charts :focus')).toHaveAccessibleName(
    /^Top containers/,
  );
});

test('the fleet Containers tab filters across hosts and opens the Container Inspector', async ({
  page,
  openFixture,
}) => {
  await openServers(page, openFixture, '/servers/');

  await page.locator('.segment', { hasText: 'Containers' }).click();
  await expect.poll(() => location(page)).toBe('/servers?view=containers');
  await expect(page.getByText('18 containers across 4 systems')).toBeVisible();

  await page.getByRole('button', { name: 'Updates (2)' }).click();
  await expect(page.locator('.server-table tbody tr')).toHaveCount(2);

  await page.getByRole('button', { name: /open-webui/ }).click();

  const dialog = page.getByRole('dialog', { name: 'open-webui' });

  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Update available')).toBeVisible();

  await dialog.getByRole('tab', { name: 'Logs' }).click();
  await expect(dialog.getByText(/\[open-webui\] service ready on atlas/)).toBeVisible();

  await dialog.getByRole('tab', { name: 'Inspect' }).click();
  await expect(dialog.getByText('Docker Compose')).toBeVisible();
  await expect(dialog.getByText('/srv/docker/ai', { exact: true })).toBeVisible();
  await expect(dialog.getByText('/srv/docker/ai/config → /config')).toBeVisible();

  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
});

test('the cards fit a phone without scrolling sideways', async ({ page, openFixture }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openServers(page, openFixture, '/servers/at1as0000000002');
  await expect(page.getByRole('heading', { level: 2, name: 'Network', exact: true })).toBeVisible();

  const overflow = await page.evaluate(() => {
    const main = document.getElementById('main-content');

    return main ? main.scrollWidth - main.clientWidth : 0;
  });

  expect(overflow).toBeLessThanOrEqual(0);
});

type Box = [left: number, top: number, width: number, height: number];

const boxes = (page: Page, rows: string) =>
  page.evaluate((rowSelector) => {
    const place = (selector: string): Box[] =>
      [...document.querySelectorAll(selector)].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();

        return [left, top, width, height].map(Math.round) as Box;
      });

    return {
      blocks: place('.servers-view > *'),
      actions: place('.page-bar > *, .page-bar-actions > *'),
      rows: place(rowSelector),
    };
  }, rows);

const STEADY_READINGS_AT = Date.UTC(2026, 11, 26, 4);

const holding = async (
  page: Page,
  openFixture: Open,
  route: string,
  { width, systems }: { width: number; systems?: DemoBeszelOptions['systems'] },
) => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  await page.setViewportSize({ width, height: 900 });
  await openServers(page, openFixture, route, {
    held,
    now: () => STEADY_READINGS_AT,
    ...(systems ? { systems } : {}),
  });
  await expect(page.locator('[role="status"][aria-busy="true"]')).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  return release;
};

const expectSame = (loaded: Box[], loading: Box[]) => {
  expect(loaded).toHaveLength(loading.length);
  loaded.forEach((box, index) =>
    box.forEach((value, side) =>
      expect(Math.abs(value - (loading[index]?.[side] ?? Number.NaN))).toBeLessThanOrEqual(1),
    ),
  );
};

const settled = async (page: Page) => {
  await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
};

for (const width of [1280, 390]) {
  test(`the overview's skeleton is the five cards, the count line and a warning, where each lands, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const release = await holding(page, openFixture, '/servers/', { width });

    try {
      const loading = await boxes(page, '.server-card');

      await expect(page.getByRole('radio', { name: '1 hour' })).toBeChecked();
      release();
      await settled(page);
      await expect(page.locator('.servers-notice')).toContainText("atlas's disk is 81% full");

      const loaded = await boxes(page, '.server-card');

      expect(loading.rows).toHaveLength(5);
      expectSame(loaded.rows, loading.rows);
      expectSame(loaded.blocks, loading.blocks);
      expectSame(loaded.actions, loading.actions);
    } finally {
      release();
    }
  });

  test(`a server's skeleton is its header, the meters and the four charts, each where it lands, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const release = await holding(page, openFixture, '/servers/g1ad0s000000001', { width });

    try {
      const loading = await boxes(page, '.server-chart, .server-meter');

      await expect(page.getByRole('radio', { name: '1 hour' })).toBeChecked();
      release();
      await settled(page);
      await expect(page.getByRole('heading', { level: 1, name: 'GLaDOS' })).toBeVisible();

      const loaded = await boxes(page, '.server-chart, .server-meter');

      expect(loading.rows).toHaveLength(7);
      expectSame(loaded.rows, loading.rows);
      expectSame(loaded.blocks, loading.blocks);
    } finally {
      release();
    }
  });
}

test('a server opened from the list shows all its meters while it loads', async ({
  page,
  openFixture,
}) => {
  await openServers(page, openFixture, '/servers/');
  await page.route(/\/api\/servers\/at1as/, () => {});
  await page.getByRole('link', { name: 'atlas, Up 12 days' }).click();
  await expect(page.getByRole('status', { name: 'Reading Beszel' })).toBeAttached();
  await expect(page.locator('.server-meter')).toHaveCount(4);
});

test('with no systems, the skeleton never says so before Beszel answers', async ({
  page,
  openFixture,
}) => {
  const release = await holding(page, openFixture, '/servers/', { width: 1280, systems: [] });

  try {
    await expect(page.locator('.server-card')).toHaveCount(5);
    await expect(page.getByText('No systems yet')).toHaveCount(0);
    release();
    await expect(page.getByRole('heading', { name: 'No systems yet' })).toBeVisible();
    await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
  } finally {
    release();
  }
});

test('the next visit draws as many cards and warnings as the last one showed, each where it lands', async ({
  page,
  openFixture,
}) => {
  const down = (hub: ReturnType<typeof createDemoBeszel>) => {
    hub.system('Core-Zero').status = 'down';
  };

  await openServers(page, openFixture, '/servers/', { change: down });
  await expect(page.locator('.servers-notice li')).toHaveCount(2);
  await settled(page);

  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  try {
    await openServers(page, openFixture, '/servers/', { held, change: down });
    await expect(page.locator('[role="status"][aria-busy="true"]')).toBeAttached();
    await expect(page.locator('.servers-notice li')).toHaveCount(2);

    const loading = await boxes(page, '.server-card');

    release();
    await settled(page);

    const loaded = await boxes(page, '.server-card');

    expect(loading.rows).toHaveLength(5);
    expectSame(loaded.rows, loading.rows);
    expectSame(loaded.blocks, loading.blocks);
  } finally {
    release();
  }
});
