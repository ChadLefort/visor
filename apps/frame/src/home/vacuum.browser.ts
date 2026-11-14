import type { Page } from '@playwright/test';
import { DEFAULT_FRAME_LAYOUT, type FrameEntity } from '@visor/shared/frame';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';
import { fixtureHome } from '../testing/sections.fixture';
import type { FrameServer } from '../testing/server.fixture';

test.use(FRAME_SCREEN);

// The owner's Roborock: routines as buttons, a cleaning-mode select, rooms mapped to areas.
const DORETTA: FrameEntity = {
  id: 'vacuum.doretta',
  kind: 'vacuum',
  name: 'Doretta',
  area: 'kitchen',
  state: 'docked',
  sensitive: false,
  battery: 100,
  fanSpeed: 'balanced',
  fanSpeeds: ['quiet', 'balanced', 'turbo', 'max', 'max_plus', 'custom'],
  rooms: [
    { id: 'kitchen', name: 'Kitchen' },
    { id: 'living', name: 'Living room' },
    { id: 'office', name: 'Office' },
  ],
  routines: [
    { id: 'button.doretta_after_meals', name: 'After Meals', icon: 'utensils' },
    { id: 'button.doretta_poopy_scoopy', name: 'Poopy Scoopy', icon: 'cat' },
  ],
  choices: [
    {
      id: 'select.doretta_cleaning_mode',
      name: 'Cleaning mode',
      option: 'vac_and_mop',
      options: ['vacuum', 'vac_and_mop', 'mop', 'custom'],
    },
    {
      id: 'select.doretta_mop_mode',
      name: 'Mop mode',
      option: 'standard',
      options: ['standard', 'deep', 'deep_plus', 'fast', 'smart_mode', 'custom'],
    },
    {
      id: 'select.doretta_mop_intensity',
      name: 'Mop intensity',
      option: 'medium',
      options: ['off', 'low', 'medium', 'high', 'custom_water_flow', 'smart_mode', 'custom'],
    },
  ],
};

const showHome = async (page: Page, frame: FrameServer, openFrame: () => Promise<void>) => {
  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [
      {
        id: 'home',
        title: 'Home',
        areaChips: false,
        pages: [
          { cards: [{ id: 'vac', kind: 'entity', entity: DORETTA.id, x: 0, y: 1, w: 5, h: 2 }] },
        ],
      },
    ],
  });
  frame.push('home', { ...fixtureHome(), entities: [DORETTA] });
  await openFrame();
  await photoShown(page);
  // One tab has no tab bar: waking shows it.
  await page.getByRole('button', { name: 'Show today' }).tap();

  return page.locator('.tile').filter({ has: page.getByText('Doretta', { exact: true }) });
};

const homeCalls = (frame: FrameServer) =>
  frame.calls.filter(({ path }) => path === '/home/call').map(({ body }) => body);

test('a docked vacuum offers its routines and runs one', async ({ page, frame, openFrame }) => {
  const card = await showHome(page, frame, openFrame);

  await expect(card).toContainText('Docked, 100%');
  await expect(card.locator('.card-control button')).toHaveText(['After Meals', 'Poopy Scoopy']);

  await card.getByRole('button', { name: 'Poopy Scoopy' }).tap();
  await expect
    .poll(() => homeCalls(frame))
    .toEqual([
      { entity: DORETTA.id, service: 'press', data: { part: 'button.doretta_poopy_scoopy' } },
    ]);
});

test('its screen cleans the rooms picked and sets its suction and mode', async ({
  page,
  frame,
  openFrame,
}) => {
  const card = await showHome(page, frame, openFrame);

  await card.getByRole('button', { name: 'Doretta settings' }).tap();

  const suction = page.getByRole('group', { name: 'Suction' });
  const mode = page.getByRole('group', { name: 'Cleaning mode' });

  // The app-defined custom levels stay off the screen; the rest read as people say them.
  await expect(suction.getByRole('button')).toHaveText([
    'Quiet',
    'Balanced',
    'Turbo',
    'Max',
    'Max+',
  ]);
  await expect(mode.getByRole('button')).toHaveText(['Vacuum', 'Vacuum and mop', 'Mop']);
  await expect(mode.getByRole('button', { name: 'Vacuum and mop' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Its three settings scroll; Clean and Dock stay on screen under them.
  await expect(page.getByRole('button', { name: 'Clean everywhere' })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Dock' })).toBeInViewport();

  const rooms = page.getByRole('group', { name: 'Rooms' });

  await rooms.getByRole('button', { name: 'Kitchen' }).tap();
  await rooms.getByRole('button', { name: 'Office' }).tap();
  await expect(rooms.getByRole('button', { name: 'Office' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('button', { name: 'Clean 2 rooms' }).tap();
  await suction.getByRole('button', { name: 'Turbo' }).tap();
  await mode.getByRole('button', { name: 'Mop', exact: true }).tap();

  await expect
    .poll(() => homeCalls(frame))
    .toEqual([
      { entity: DORETTA.id, service: 'clean_area', data: { areas: ['kitchen', 'office'] } },
      { entity: DORETTA.id, service: 'set_fan_speed', data: { mode: 'turbo' } },
      {
        entity: DORETTA.id,
        service: 'select_option',
        data: { part: 'select.doretta_cleaning_mode', mode: 'mop' },
      },
    ]);
});

test('its map draws the home and picks the rooms whose names are tapped', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [
      {
        id: 'home',
        title: 'Home',
        areaChips: false,
        pages: [
          { cards: [{ id: 'vac', kind: 'entity', entity: DORETTA.id, x: 0, y: 1, w: 5, h: 2 }] },
        ],
      },
    ],
  });
  frame.push('home', { ...fixtureHome(), entities: [{ ...DORETTA, mapVersion: 'map-1' }] });
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Doretta settings' }).tap();

  const map = page.locator('.vacuum-map');

  // The fixture home: four rooms, the hall not mapped to an area, and the robot in the living room.
  await expect(map.locator('.map-room')).toHaveCount(4);
  await expect(map.getByRole('button', { name: 'Hall' })).toBeDisabled();
  await expect(map.locator('.vacuum-map-robot .robot')).toHaveCount(1);

  await map.getByRole('button', { name: 'Kitchen' }).tap();
  await map.getByRole('button', { name: 'Office' }).tap();
  await expect(map.locator('.map-room.is-picked')).toHaveCount(2);
  await expect(map.getByRole('button', { name: 'Office' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Clean 2 rooms' }).tap();
  await expect
    .poll(() => homeCalls(frame))
    .toEqual([
      { entity: DORETTA.id, service: 'clean_area', data: { areas: ['kitchen', 'office'] } },
    ]);
});

test('a drag on its map marks an area, and Clean this area cleans just that', async ({
  page,
  frame,
  openFrame,
}) => {
  await showHome(page, frame, openFrame);
  frame.push('home', { ...fixtureHome(), entities: [{ ...DORETTA, mapVersion: 'map-1' }] });
  await page.getByRole('button', { name: 'Doretta settings' }).tap();
  await page.getByRole('button', { name: 'Draw an area' }).tap();
  await expect(page.getByText('Drag across the map to mark an area')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pick all' })).toHaveCount(0);

  // From cell (4, 3) to (14, 9) of the fixture's 40 by 23 map.
  const box = await page.locator('.vacuum-map').boundingBox();

  if (!box) throw new Error('The map has no box.');

  const at = (x: number, y: number) =>
    [box.x + (x / 40) * box.width, box.y + (y / 23) * box.height] as const;

  await page.mouse.move(...at(4, 3));
  await page.mouse.down();
  await page.mouse.move(...at(9, 6), { steps: 4 });
  await page.mouse.move(...at(14, 9), { steps: 4 });
  await page.mouse.up();

  await expect(page.locator('.map-zone')).toHaveCount(1);
  await expect(page.getByText('Area marked')).toBeVisible();
  await page.getByRole('button', { name: 'Clean this area' }).tap();
  await expect.poll(() => homeCalls(frame).length).toBe(1);

  const [call] = homeCalls(frame) as [{ service: string; data: { zone: number[] } }];

  expect(call.service).toBe('clean_zone');
  [4, 3, 14, 9].forEach((cell, i) => expect(call.data.zone[i]).toBeCloseTo(cell, 0));

  // Clear takes it off; Pick rooms goes back to picking rooms.
  await page.getByRole('button', { name: 'Clear' }).tap();
  await expect(page.locator('.map-zone')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Clean everywhere' })).toBeVisible();
  await page.getByRole('button', { name: 'Pick rooms' }).tap();
  await expect(page.getByRole('button', { name: 'Pick all' })).toBeVisible();
});

test('a card set to show its buttons starts, stops, docks and finds the robot', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [
      {
        id: 'home',
        title: 'Home',
        areaChips: false,
        pages: [
          {
            cards: [
              {
                id: 'vac',
                kind: 'entity',
                entity: DORETTA.id,
                x: 0,
                y: 1,
                w: 5,
                h: 2,
                controls: true,
              },
            ],
          },
        ],
      },
    ],
  });
  frame.push('home', { ...fixtureHome(), entities: [DORETTA] });
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();

  const card = page.locator('.tile').filter({ has: page.getByText('Doretta', { exact: true }) });

  await expect
    .poll(() =>
      card
        .locator('.card-control button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))),
    )
    .toEqual(['Start', 'Stop', 'Dock', 'Locate']);
  // Docked, so there's nowhere to go home to.
  await expect(card.getByRole('button', { name: 'Dock' })).toBeDisabled();

  await card.getByRole('button', { name: 'Locate' }).tap();
  await card.getByRole('button', { name: 'Start' }).tap();
  await expect(card.getByRole('button', { name: 'Pause' })).toBeVisible();
  await card.getByRole('button', { name: 'Stop' }).tap();
  await expect
    .poll(() => homeCalls(frame))
    .toEqual([
      { entity: DORETTA.id, service: 'locate' },
      { entity: DORETTA.id, service: 'start' },
      { entity: DORETTA.id, service: 'stop' },
    ]);
});

test('while it cleans the card shows the robot at work, with Pause and Dock', async ({
  page,
  frame,
  openFrame,
}) => {
  const card = await showHome(page, frame, openFrame);

  frame.push('home', {
    ...fixtureHome(),
    entities: [{ ...DORETTA, state: 'cleaning', battery: 72 }],
  });

  await expect(card).toContainText('Cleaning, 72%');
  await expect(card.locator('.tile-icon .robot .robot-spin')).toHaveCount(1);
  await expect(card.locator('.card-control button')).toHaveText(['Pause', 'Dock']);

  await card.getByRole('button', { name: 'Pause' }).tap();
  await expect(card).toContainText('Paused, 72%');
  await expect.poll(() => homeCalls(frame)).toEqual([{ entity: DORETTA.id, service: 'pause' }]);
});

test("Upkeep opens the vacuum's parts, dock, errors, settings and history", async ({
  page,
  frame,
  openFrame,
}) => {
  const card = await showHome(page, frame, openFrame);

  await card.getByRole('button', { name: 'Doretta settings' }).tap();
  await page.getByRole('button', { name: 'Upkeep' }).tap();
  await expect(page.getByText('Upkeep and history')).toBeVisible();

  const parts = page.getByRole('region', { name: 'Parts' });

  await expect(parts.getByRole('listitem')).toHaveText([
    /Main brush.*212 h left/,
    /Side brush.*98 h left/,
    /Filter.*64 h left/,
    /Sensors.*Clean soon/,
  ]);
  await expect(parts.locator('.upkeep-bar span').first()).toHaveAttribute('style', 'width: 71%;');
  await expect(page.getByRole('region', { name: 'At the dock' })).toContainText('Water tank');
  await expect(page.getByRole('region', { name: 'Errors' })).toContainText('None right now');
  await expect(page.getByText('10:00 PM to 8:00 AM')).toBeVisible();

  const history = page.getByRole('region', { name: 'History' });

  await expect(history).toContainText('212');
  await expect(history).toContainText('6,240 m²');
  await expect(history.getByRole('listitem')).toHaveCount(3);
  await expect(history.getByRole('listitem').first()).toContainText('46 min');

  const shots = process.env.FRAME_SHEETS;

  if (shots) await page.screenshot({ path: `${shots}/vacuum-upkeep.png` });

  // Do Not Disturb goes to the vacuum's own switch, and its voice to its own number.
  const dnd = page.getByRole('switch', { name: 'Do Not Disturb' });

  await dnd.tap();
  await expect(dnd).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('slider').fill('30');
  await expect
    .poll(() => homeCalls(frame))
    .toEqual([
      {
        entity: DORETTA.id,
        service: 'turn_off',
        data: { part: 'switch.doretta_do_not_disturb' },
      },
      {
        entity: DORETTA.id,
        service: 'set_value',
        data: { part: 'number.doretta_volume', value: 30 },
      },
    ]);
  await expect(page.locator('.upkeep-volume-value')).toHaveText('30');

  // Back to the vacuum, then Home.
  await page.getByRole('button', { name: 'Back to Doretta' }).tap();
  await expect(page.getByRole('button', { name: 'Upkeep' })).toBeVisible();
});

test('a vacuum that reports nothing of its upkeep says so', async ({ page, frame, openFrame }) => {
  frame.setUpkeep({});

  const card = await showHome(page, frame, openFrame);

  await card.getByRole('button', { name: 'Doretta settings' }).tap();
  await page.getByRole('button', { name: 'Upkeep' }).tap();
  await expect(page.getByText("Doretta doesn't report its parts or history.")).toBeVisible();
  await expect(page.getByRole('region', { name: 'Parts' })).toHaveCount(0);
});
