import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Page } from '@playwright/test';
import { DEFAULT_FRAME_LAYOUT } from '@visor/frame-shared/wire/frame';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';
import type { FrameServer } from '../testing/server.fixture';

test.use(FRAME_SCREEN);

const CARDS = [
  'cover.living_blinds',
  'cover.study_desk',
  'cover.garage',
  'lock.front_door',
  'fan.bedroom',
  'switch.fan',
];

const showHome = async (page: Page, frame: FrameServer, openFrame: () => Promise<void>) => {
  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [
      {
        id: 'home',
        title: 'Home',
        areaChips: false,
        pages: [
          {
            cards: CARDS.map((entity, index) => ({
              id: entity,
              kind: 'entity',
              entity,
              x: (index % 3) * 5,
              y: 1 + Math.floor(index / 3) * 2,
              w: 5,
              h: 2,
            })),
          },
        ],
      },
    ],
  });
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
};

const card = (page: Page, name: string) =>
  page.locator('.tile').filter({ has: page.getByText(name, { exact: true }) });

const shoot = async (page: Page, name: string) => {
  const png = await page.screenshot();
  const directory = process.env.FRAME_SHEETS;

  await test.info().attach(`${name}.png`, { body: png, contentType: 'image/png' });

  if (!directory) return;

  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `screen-${name}.png`), png);
};

const homeCalls = (frame: FrameServer) =>
  frame.calls.filter(({ path }) => path === '/home/call').map(({ body }) => body);

test('only the covers, locks and fans that do more than their card have an arrow', async ({
  page,
  frame,
  openFrame,
}) => {
  await showHome(page, frame, openFrame);

  await shoot(page, 'cards');

  for (const [name, arrow] of [
    ['Living room blinds', 1],
    ['Study Desk', 0],
    ['Garage door', 1],
    ['Front door', 1],
    ['Bedroom fan', 1],
    ['Ceiling fan', 1],
  ] as const) {
    await expect(card(page, name).locator('.card-more')).toHaveCount(arrow);
  }

  const fan = card(page, 'Bedroom fan');

  await expect(fan).toContainText('Speed 2 of 4');
  await expect(fan.getByRole('group', { name: 'Speed' }).getByRole('button')).toHaveText([
    '1',
    '2',
    '3',
    '4',
  ]);
  await fan.getByRole('button', { name: '4', exact: true }).tap();
  await expect(fan).toContainText('Speed 4 of 4');
  await expect
    .poll(() => homeCalls(frame))
    .toEqual([{ entity: 'fan.bedroom', service: 'set_percentage', data: { percentage: 100 } }]);
});

test("a cover's window is its slider, with its steps and tilt", async ({
  page,
  frame,
  openFrame,
}) => {
  await showHome(page, frame, openFrame);
  await card(page, 'Living room blinds')
    .getByRole('button', { name: /settings/ })
    .tap();

  await expect(page.locator('.detail-title')).toContainText('Living room, Open');
  await expect(page.locator('.cover-open')).toHaveText('50% open');
  await shoot(page, 'cover');
  await expect(page.getByRole('group', { name: 'Move' }).getByRole('button')).toHaveText([
    'Open',
    'Stop',
    'Close',
  ]);
  await expect(page.getByRole('group', { name: 'Tilt' }).getByRole('button')).toHaveText([
    'Closed',
    'Half',
    'Open',
  ]);

  const window = page.locator('.cover-window');
  const box = await window.boundingBox();

  if (!box) throw new Error('No window');

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3, { steps: 5 });
  await expect(page.locator('.cover-open')).toHaveText('70% open');
  await page.mouse.up();

  await page.getByRole('group', { name: 'Tilt' }).getByRole('button', { name: 'Open' }).tap();
  await page.getByRole('group', { name: 'Position' }).getByRole('button', { name: '25%' }).tap();
  await expect(page.locator('.cover-open')).toHaveText('25% open');

  await expect
    .poll(() => homeCalls(frame))
    .toEqual([
      { entity: 'cover.living_blinds', service: 'set_cover_position', data: { position: 70 } },
      {
        entity: 'cover.living_blinds',
        service: 'set_cover_tilt_position',
        data: { position: 100 },
      },
      { entity: 'cover.living_blinds', service: 'set_cover_position', data: { position: 25 } },
    ]);
});

test('unlocking asks first, locking never does', async ({ page, frame, openFrame }) => {
  await showHome(page, frame, openFrame);

  const door = card(page, 'Front door');
  const prompt = page.getByRole('dialog', { name: 'Unlock Front door?' });

  await door.getByRole('button', { name: 'Unlock', exact: true }).tap();
  await expect(prompt.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await prompt.getByRole('button', { name: 'Cancel' }).tap();
  await expect(prompt).toHaveCount(0);
  await expect(door.locator('.card-status')).toHaveText('Locked');

  await door.getByRole('button', { name: /settings/ }).tap();

  await expect(page.locator('.lock-ring')).toHaveClass(/is-locked/);
  await expect(page.locator('.lock-ring')).toContainText('Locked');
  await expect(page.locator('.lock-facts')).toHaveText(/Door\s*Closed\s*Battery\s*82%/);
  await shoot(page, 'lock');

  await page.locator('.lock-action').tap();
  await expect(page.getByRole('dialog')).toContainText('Unlock Front door?');
  await page.getByRole('dialog').getByRole('button', { name: 'Unlock' }).tap();
  await expect(page.locator('.lock-ring')).toHaveClass(/is-open/);
  await expect(page.locator('.lock-action')).toHaveText('Lock');

  await page.locator('.lock-action').tap();
  await expect(page.locator('.lock-ring')).toHaveClass(/is-locked/);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  expect(homeCalls(frame).map((body) => (body as { service: string }).service)).toEqual([
    'unlock',
    'unlock',
    'unlock',
    'lock',
  ]);
});

test('a fan shows only what it reports: speeds, swing, direction and presets', async ({
  page,
  frame,
  openFrame,
}) => {
  await showHome(page, frame, openFrame);
  await card(page, 'Bedroom fan')
    .getByRole('button', { name: /settings/ })
    .tap();

  await expect(page.locator('.fan-level')).toHaveText('50%');
  await shoot(page, 'fan');
  await expect(page.getByRole('group', { name: 'Speed' }).getByRole('button')).toHaveText([
    'Off',
    '1',
    '2',
    '3',
    '4',
  ]);
  await expect(page.getByRole('group', { name: 'Direction' }).getByRole('button')).toHaveText([
    'Forward, summer',
    'Reverse, winter',
  ]);
  await expect(page.getByRole('group', { name: 'Preset' }).getByRole('button')).toHaveText([
    'Normal',
    'Breeze',
    'Sleep',
  ]);

  await page.getByRole('group', { name: 'Speed' }).getByRole('button', { name: '3' }).tap();
  await expect(page.locator('.fan-level')).toHaveText('75%');
  await page.getByRole('switch', { name: 'Oscillate' }).tap();
  await expect(page.getByRole('switch', { name: 'Oscillate' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await page.getByRole('button', { name: 'Reverse, winter' }).tap();
  await page.getByRole('button', { name: 'Sleep' }).tap();
  await page.getByRole('group', { name: 'Speed' }).getByRole('button', { name: 'Off' }).tap();
  await expect(page.locator('.fan-level')).toHaveText('Off');

  await expect
    .poll(() => homeCalls(frame))
    .toEqual([
      { entity: 'fan.bedroom', service: 'set_percentage', data: { percentage: 75 } },
      { entity: 'fan.bedroom', service: 'oscillate', data: { oscillating: false } },
      { entity: 'fan.bedroom', service: 'set_direction', data: { mode: 'reverse' } },
      { entity: 'fan.bedroom', service: 'set_preset_mode', data: { mode: 'sleep' } },
      { entity: 'fan.bedroom', service: 'turn_off' },
    ]);
});
