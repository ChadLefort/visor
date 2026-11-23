import type { Page } from '@playwright/test';
import { DEFAULT_FRAME_LAYOUT, type FrameCard } from '@visor/shared/frame';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';
import { fixtureHome, fixtureSheetEntities } from '../testing/sections.fixture';
import type { FrameServer } from '../testing/server.fixture';

// Mid-afternoon in the page's zone, so what changed hours ago still changed today.
const NOW = Date.parse('2026-11-11T15:00:00Z');

test.use({ ...FRAME_SCREEN, now: NOW });

const IDS = [
  'switch.coffee',
  'binary_sensor.mudroom_door',
  'scene.movie_night',
  'alarm.home',
  'cover.garage',
  'person.resident',
];

/** Home with the smaller kinds' cards, four by two, two to a row, and nothing else. */
const showHome = async (page: Page, frame: FrameServer, openFrame: () => Promise<void>) => {
  const cards: FrameCard[] = IDS.map((entity, index) => ({
    id: entity,
    kind: 'entity',
    entity,
    x: (index % 3) * 5,
    y: 1 + Math.floor(index / 3) * 2,
    w: 5,
    h: 2,
  }));

  const home = fixtureHome();

  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [{ id: 'home', title: 'Home', areaChips: false, pages: [{ cards }] }],
  });
  frame.push('home', {
    ...home,
    entities: [
      ...home.entities.filter(({ id }) => id === 'cover.garage'),
      ...fixtureSheetEntities(NOW),
    ],
  });
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
};

const card = (page: Page, name: string) =>
  page.locator('.tile').filter({ has: page.getByText(name, { exact: true }) });

const homeCalls = (frame: FrameServer) =>
  frame.calls.filter(({ path }) => path === '/home/call').map(({ body }) => body);

test('a switch opens as a sheet over Home with its power, and toggles there', async ({
  page,
  frame,
  openFrame,
}) => {
  await showHome(page, frame, openFrame);
  await card(page, 'Coffee Maker').getByRole('button', { name: 'Coffee Maker settings' }).tap();

  const sheet = page.getByRole('dialog', { name: 'Coffee Maker' });

  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('Kitchen, on for 12 m', { exact: true })).toBeVisible();
  await expect(sheet.getByText('1.2 kW')).toBeVisible();

  // The sheet sits inside the frame, with Home's cards behind it.
  const box = await sheet.locator('.modal-card').boundingBox();

  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(800);
  await expect(card(page, 'Back Door')).toBeAttached();

  await sheet.getByRole('switch', { name: 'Coffee Maker power' }).tap();
  await expect
    .poll(() => homeCalls(frame))
    .toEqual([{ entity: 'switch.coffee', service: 'turn_off' }]);
  await expect(sheet.getByText('Off', { exact: true })).toBeVisible();

  await sheet.getByRole('button', { name: 'Close' }).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a door, a person and a scene show their state, and the scene runs', async ({
  page,
  frame,
  openFrame,
}) => {
  await showHome(page, frame, openFrame);

  await card(page, 'Back Door').getByRole('button', { name: 'Back Door settings' }).tap();
  await expect(page.getByRole('dialog', { name: 'Back Door' })).toContainText(
    'Outside, open for 3 m',
  );
  await page.mouse.click(40, 760);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await expect(card(page, 'Chell')).toContainText(/Home since 12:30\sPM/);
  await card(page, 'Chell').getByRole('button', { name: 'Chell settings' }).tap();
  await expect(page.getByRole('dialog', { name: 'Chell' })).toContainText('76% battery');
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).tap();

  await card(page, 'Movie Night').getByRole('button', { name: 'Movie Night settings' }).tap();

  const scene = page.getByRole('dialog', { name: 'Movie Night' });

  await expect(scene).toContainText('Living room, scene, 4 devices');
  await expect(scene.getByRole('listitem')).toHaveText([
    /Living room lights\s*On/,
    /Blinds\s*Closed/,
    /Living Room\s*Idle/,
    /Ceiling Fan\s*Off/,
  ]);
  await scene.getByRole('button', { name: 'Run' }).tap();
  await expect
    .poll(() => homeCalls(frame))
    .toEqual([{ entity: 'scene.movie_night', service: 'turn_on' }]);
});

test('an alarm arms at once, and disarms with its code only after asking', async ({
  page,
  frame,
  openFrame,
}) => {
  await showHome(page, frame, openFrame);

  // Its card arms without a code, as this alarm wants none to arm.
  await card(page, 'Home Alarm').getByRole('button', { name: 'Arm away' }).tap();
  await expect(card(page, 'Home Alarm')).toContainText('Armed away');

  await card(page, 'Home Alarm').getByRole('button', { name: 'Disarm' }).tap();

  // Disarming wants the code, so the card opens the sheet and its keypad instead.
  const sheet = page.getByRole('dialog', { name: 'Home Alarm' });
  const disarm = sheet.getByRole('button', { name: 'Disarm' });

  await expect(disarm).toBeDisabled();

  for (const digit of ['1', '2', '3', '5']) await sheet.getByRole('button', { name: digit }).tap();

  await sheet.getByRole('button', { name: 'Erase a digit' }).tap();
  await sheet.getByRole('button', { name: '4' }).tap();
  await expect(sheet.getByText('••••')).toBeVisible();
  await disarm.tap();

  const ask = page.getByRole('dialog', { name: 'Disarm Home Alarm?' });

  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Disarm' }).tap();
  await expect(sheet.getByRole('button', { name: 'Arm home' })).toBeVisible();
  await expect
    .poll(() => homeCalls(frame))
    .toEqual([
      { entity: 'alarm.home', service: 'alarm_arm_away' },
      { entity: 'alarm.home', service: 'alarm_disarm', data: { code: '1234' } },
      {
        entity: 'alarm.home',
        service: 'alarm_disarm',
        data: { code: '1234' },
        confirm: 'confirm-alarm.home-alarm_disarm',
      },
    ]);
});

test('a garage door offers the move its state calls for, which asks first', async ({
  page,
  frame,
  openFrame,
}) => {
  await showHome(page, frame, openFrame);
  await card(page, 'Garage door').getByRole('button', { name: 'Garage door settings' }).tap();

  const sheet = page.getByRole('dialog', { name: 'Garage door' });

  await expect(sheet.getByRole('button', { name: 'Close', exact: true })).toHaveCount(1);
  await expect(sheet.locator('.modal-footer button')).toHaveText(['Open']);
  await sheet.locator('.modal-footer').getByRole('button', { name: 'Open' }).tap();
  await page
    .getByRole('dialog', { name: 'Open Garage door?' })
    .getByRole('button', { name: 'Open' })
    .tap();
  await expect(sheet.locator('.modal-footer button')).toHaveText(['Close']);
});
