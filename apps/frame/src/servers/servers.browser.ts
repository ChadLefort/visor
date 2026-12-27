import { join } from 'node:path';

import type { Page } from '@playwright/test';
import { DEFAULT_FRAME_LAYOUT } from '@visor/frame-shared/wire/frame';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';

test.use(FRAME_SCREEN);

// With FRAME_SHEETS set, as for the contact sheets, the screens are kept to look at.
const keep = async (page: Page, name: string) => {
  const directory = process.env.FRAME_SHEETS;

  if (directory) await page.screenshot({ path: join(directory, `${name}.png`) });
};

const SERVERS_TAB = {
  id: 'servers',
  title: 'Servers',
  areaChips: false,
  pages: [
    {
      cards: [
        { id: 'glados', kind: 'server', system: 'glados', x: 0, y: 1, w: 5, h: 4 },
        { id: 'atlas', kind: 'server', system: 'atlas', x: 5, y: 1, w: 5, h: 4 },
        { id: 'pbody', kind: 'server', system: 'pbody', x: 10, y: 1, w: 5, h: 4 },
        { id: 'wheatley', kind: 'server', system: 'wheatley', x: 0, y: 5, w: 5, h: 4 },
        { id: 'corezero', kind: 'server', system: 'corezero', x: 5, y: 5, w: 5, h: 4 },
        { id: 'busy', kind: 'containers', x: 10, y: 5, w: 5, h: 4 },
      ],
    },
  ],
} as const;

test('a server card opens its last hour, and back comes to the tab', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('layout', { ...DEFAULT_FRAME_LAYOUT, tabs: [SERVERS_TAB] });
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();

  await expect(page.getByRole('button', { name: /^atlas, Up 12 days$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Core-Zero, Down' })).toHaveAttribute(
    'data-status',
    'down',
  );

  const busy = page.getByRole('region', { name: 'Busiest containers' });

  await expect(busy.locator('.row').first()).toContainText('immich-machine-learning');
  await expect(busy.locator('.row').first()).toContainText('22%');
  await keep(page, 'servers-tab');

  await page.getByRole('button', { name: /^atlas, Up 12 days$/ }).tap();
  await expect(page.getByRole('heading', { level: 1, name: 'atlas' })).toBeVisible();

  for (const title of ['Now', 'CPU', 'Memory', 'Network', 'Disk I/O']) {
    await expect(page.getByRole('region', { name: title, exact: true })).toBeVisible();
  }

  await expect(page.getByRole('region', { name: 'Now' })).toContainText('Disk81%205 of 254 GB');

  await expect(page.getByRole('region', { name: 'Network' }).locator('.sv-legend')).toContainText(
    'Received',
  );
  await keep(page, 'servers-detail');

  await page.getByRole('button', { name: 'Back to Servers' }).tap();
  await expect(page.getByRole('button', { name: /^atlas, Up 12 days$/ })).toBeVisible();

  await page.getByRole('button', { name: /^Wheatley, Up 63 days$/ }).tap();
  await expect(page.getByRole('region', { name: 'Temperature', exact: true })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Temperature', exact: true }).locator('linearGradient'),
  ).toHaveCount(1);
  await expect(page.getByRole('group', { name: 'Thermal zones' })).toContainText('cpu_thermal');
});

test('the server cards and their screen without Beszel say how to connect it', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('layout', { ...DEFAULT_FRAME_LAYOUT, tabs: [SERVERS_TAB] });
  frame.push('servers', { connected: false, systems: [], containers: [] });
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();

  await expect(page.getByText('Connect Beszel in Visor, Settings, Home lab.')).toHaveCount(6);
});
