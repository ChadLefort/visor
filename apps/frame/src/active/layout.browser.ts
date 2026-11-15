import type { Locator, Page } from '@playwright/test';
import { DEFAULT_FRAME_LAYOUT, type FrameCard, type FrameLayout } from '@visor/shared/frame';
import { FRAME_ICONS } from '@visor/shared/frame-icons';
import { moveTouches } from '@visor/testing/browser-touch.fixture';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';
import { fixtureLayout } from '../testing/sections.fixture';
import type { FrameServer } from '../testing/server.fixture';

test.use(FRAME_SCREEN);

const layout = (frame: FrameServer, changes: Partial<FrameLayout>) =>
  frame.push('layout', { ...DEFAULT_FRAME_LAYOUT, ...changes });

const box = (locator: Locator) =>
  locator.evaluate((element) => element.getBoundingClientRect().toJSON());

const wake = async (page: Page) => {
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
};

const fontSize = (locator: Locator) =>
  locator.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));

test("draws the default layout as today's screens, on the 16 by 10 grid", async ({
  page,
  openFrame,
}) => {
  await openFrame();
  await wake(page);

  // Cells are 80 px, each card 8 px in from its cells: the next event 10 wide beside the weather
  // now across the top, then needs, to-dos and working under them.
  const [header, events, weather, needs, todos, working] = await Promise.all([
    box(page.locator('.header')),
    box(page.locator('.card.events')),
    box(page.locator('.weather-now')),
    box(page.locator('.card.needs')),
    box(page.locator('.card.todos')),
    box(page.locator('.card.working')),
  ]);

  expect(header.height).toBe(80);
  expect(events).toMatchObject({ x: 8, y: 88, width: 784, height: 304 });
  expect(weather).toMatchObject({ x: 808, y: 88, width: 464, height: 304 });
  expect(needs).toMatchObject({ x: 8, y: 408, width: 384, height: 384 });
  expect(todos).toMatchObject({ x: 408, y: 408, width: 464 });
  expect(working).toMatchObject({ x: 888, y: 408, width: 384 });
  await expect(page.locator('.card.events')).toContainText('Next up');

  // Home holds the pinned entities as Visor placed them, the thermostat first and twice as wide,
  // under its area chips in 79 by 72 cells.
  await page.getByRole('button', { name: 'Home' }).tap();

  const thermostat = page.locator('.tile').filter({ has: page.getByText(/^Thermostat$/) });

  expect(await box(thermostat)).toMatchObject({ x: 16, y: 152, width: 616, height: 128 });
  await expect(page.getByRole('group', { name: 'Rooms' })).toBeVisible();
});

test('shows a quiet note on a tab without cards, never the pinned entities', async ({
  page,
  frame,
  openFrame,
}) => {
  layout(frame, {});
  await openFrame();
  await wake(page);
  await page.getByRole('button', { name: 'Home' }).tap();

  await expect(page.getByText('No cards yet. Add some in Visor, Settings, Frame.')).toBeVisible();
  await expect(page.locator('.tile')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Rooms' })).toHaveCount(0);
});

test("follows the owner's tabs, cards and idle cards, live", async ({ page, frame, openFrame }) => {
  frame.push('layout', fixtureLayout());
  await openFrame();
  await photoShown(page);

  // The clock alone over the photos, at the top right.
  await expect(page.locator('.agenda-card')).toHaveCount(0);
  expect(await box(page.locator('.clock-card'))).toMatchObject({ x: 888, y: 8, width: 384 });

  await page.getByRole('button', { name: 'Show today' }).tap();

  const nav = page.getByRole('navigation', { name: 'Views' });

  await expect(nav.getByRole('button')).toHaveText(['Climate', 'Today']);
  await expect(nav.getByRole('button', { name: 'Climate' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await nav.getByRole('button', { name: 'Today' }).tap();
  await expect(page.locator('.card.needs')).toHaveCount(0);
  expect((await box(page.locator('.card.todos'))).width).toBe(784);

  // Back to the default, the Climate tab gives way to Today, the first.
  layout(frame, {});
  await expect(nav.getByRole('button')).toHaveText(['Today', 'Home', 'Weather']);
  await expect(page.locator('.card.needs')).toBeVisible();
});

test('draws the thermostat as a dial at large size, a row when wide and a number when small', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('layout', fixtureLayout());
  await openFrame();
  await wake(page);

  const dial = page.locator('.climate-dial');

  await expect(dial.locator('.dial-ring')).toBeVisible();
  await expect(dial.locator('.dial-action')).toHaveText('Idle');
  await expect(dial.locator('.dial-target')).toHaveText('71°F');
  // The name alone in its header, no room under it, as frame-native draws it.
  await expect(dial.locator('.card-head .tile-name')).toHaveText('Thermostat');
  await expect(dial.locator('.dial-now')).toHaveText('72° now');
  // Cool mode lights the dial above the target in cool's blue, idle or not.
  await expect(dial.locator('.dial-lit')).toHaveCount(1);

  const [stroke, blue] = await dial.locator('.dial-lit').evaluate((path) => {
    const probe = document.createElement('span');

    probe.style.color = 'var(--blue)';
    path.closest('.climate-dial')?.append(probe);

    const colors = [getComputedStyle(path).stroke, getComputedStyle(probe).color];

    probe.remove();

    return colors;
  });

  expect(stroke).toBe(blue);

  const modes = dial.getByRole('group', { name: 'Mode' }).getByRole('button');

  await expect(modes).toHaveCount(3);
  await expect(dial.getByRole('button', { name: 'Cool' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dial.locator('.dial-footer')).toHaveText(/Fan auto.*Permanent hold.*41% humidity/);

  await dial.getByRole('button', { name: 'Raise target' }).tap();
  await expect(dial.locator('.dial-target')).toHaveText('72°F');

  const dialBox = await box(dial);

  // Six by nine under the area chips: 79 by 72 cells less the margins.
  expect(dialBox).toMatchObject({ x: 16, y: 152, width: 458, height: 632 });

  // The same thermostat, wide: a row with its steps; small: the number and what it does.
  await expect(page.locator('.tile.is-row').filter({ hasText: 'Idle, cool at' })).toBeVisible();
  await expect(page.locator('.climate-small')).toContainText('Idle, cool at 71°');
});

test('draws wide sensors with their last day, and a tall light with its bar', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('layout', fixtureLayout());
  await openFrame();
  await wake(page);

  const temperature = page.locator('.sensor-card').filter({ has: page.locator('.sensor-graph') });

  await expect(temperature).toHaveCount(2);
  await expect(temperature.first().locator('.card-status')).toHaveText('71.7°');
  // Two rows high: no room for today's range.
  await expect(temperature.locator('.sensor-range')).toHaveCount(0);

  const area = await temperature
    .first()
    .locator('.sensor-area')
    .evaluate((path) => ({
      opacity: getComputedStyle(path).fillOpacity,
      gradient: getComputedStyle(path).fill.includes('url('),
    }));

  expect(area).toEqual({ opacity: '0.25', gradient: false });

  // The value under the name, the size of every card's status.
  const value = await temperature
    .first()
    .locator('.card-status')
    .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));

  expect(value).toBe(15);

  // A sensor three cells wide shows its value alone.
  const small = page.locator('.sensor-card').filter({ hasNot: page.locator('.sensor-graph') });

  await expect(small).toContainText('71.7°');

  const lamp = page.locator('.light-card');

  await expect(lamp.getByRole('slider', { name: 'Brightness' })).toHaveCount(1);
  await expect(lamp).toContainText('80%');

  // The graph sits right of all the text, from near the top out to the card's right and bottom
  // edges, at 2 and 3 cells high; at 3, today's range sits under the header.
  for (const h of [2, 3]) {
    layout(frame, {
      tabs: [
        {
          id: 'tab-1',
          title: 'Climate',
          areaChips: false,
          pages: [
            {
              cards: [
                {
                  id: 'w5',
                  kind: 'entity',
                  entity: 'sensor.living_temperature',
                  x: 0,
                  y: 1,
                  w: 5,
                  h,
                },
                { id: 'w8', kind: 'entity', entity: 'sensor.living_humidity', x: 5, y: 1, w: 8, h },
              ],
            },
          ],
        },
      ],
    });

    const wide = page.locator('.sensor-card.has-graph').nth(1);

    await expect.poll(async () => box(wide)).toMatchObject({ width: 624, height: h * 80 - 16 });

    for (const card of await page.locator('.sensor-card.has-graph').all()) {
      const [outer, texts, graph] = await Promise.all([
        box(card),
        card
          .locator('.tile-name, .card-status, .sensor-range')
          .evaluateAll((lines) => lines.map((line) => line.getBoundingClientRect().right)),
        box(card.locator('.sensor-graph')),
      ]);

      expect(outer.height).toBe(h * 80 - 16);
      // Beside the text, never under it: past its end and from 38% across.
      expect(graph.x).toBeGreaterThan(Math.max(...texts));
      expect(graph.x).toBeGreaterThanOrEqual(outer.x + outer.width * 0.38 - 1);
      expect(graph.y - outer.y).toBeLessThanOrEqual(outer.height * 0.3);
      // Out to the edges inside the 1 px border, where the card's corner clips it.
      expect(Math.round(graph.x + graph.width)).toBe(outer.x + outer.width - 1);
      expect(Math.round(graph.y + graph.height)).toBe(outer.y + outer.height - 1);
    }
  }
});

test('filters entity cards by the area chips', async ({ page, frame, openFrame }) => {
  frame.push('layout', fixtureLayout());
  await openFrame();
  await wake(page);

  const rooms = page.getByRole('group', { name: 'Rooms' });

  await expect(rooms.getByRole('button')).toHaveText(['All', 'Kitchen', 'Living room']);

  // Their own 48 px row under the 80 px header, as frame-native draws it, and the cards 8 px below
  // in rows 1 to 9 of 72 px, each 8 px in from its cells.
  expect(await box(rooms)).toMatchObject({ y: 80, height: 48 });
  expect(await box(page.locator('.climate-dial'))).toMatchObject({ x: 16, y: 152, height: 632 });
  expect(await box(page.locator('.light-card'))).toMatchObject({
    x: 16 + 12 * 79,
    y: 152,
    width: 4 * 79 - 16,
    height: 5 * 72 - 16,
  });

  // Each chip's icon before its name, "All" a grid, in the chip's color: accent once picked.
  const utensils = `path[d="${FRAME_ICONS.utensils.node.find(([tag]) => tag === 'path')?.[1].d ?? ''}"]`;
  // The grid's four squares.
  const grid = 'rect[x="14"][y="14"]';

  const kitchen = rooms.getByRole('button', { name: 'Kitchen' });

  const colors = (chip: typeof kitchen) =>
    chip.evaluate((element) => [
      getComputedStyle(element).color,
      getComputedStyle(element.querySelector('svg') ?? element).color,
    ]);

  await expect(rooms.getByRole('button', { name: 'All' }).locator(grid)).toHaveCount(1);
  await expect(kitchen.locator(utensils)).toHaveCount(1);

  const [before] = await colors(kitchen);

  await kitchen.tap();

  const [text, icon] = await colors(kitchen);

  expect(icon).toBe(text);
  expect(text).not.toBe(before);
  await expect(page.locator('.climate-dial')).toHaveCount(0);
  await expect(page.locator('.light-card')).toBeVisible();
  // The room's own cards alone, packed; the weather isn't the kitchen's. All brings it back.
  await expect(page.getByRole('region', { name: 'Now' })).toHaveCount(0);
  await page.getByRole('group', { name: 'Rooms' }).getByRole('button', { name: 'All' }).tap();
  await expect(page.getByRole('region', { name: 'Now' })).toBeVisible();
});

test('scales sizes by the owner choice, keeping body text at 16 px or more', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  await wake(page);

  const title = page.locator('.need-title').first();
  const todo = page.locator('.todo-title').first();

  expect(await fontSize(title)).toBe(20);

  layout(frame, { scale: 'large' });
  await expect.poll(() => fontSize(title)).toBe(24);

  layout(frame, { scale: 'compact' });
  await expect.poll(() => fontSize(title)).toBe(17);
  expect(await fontSize(todo)).toBe(16);
  // The grid stays the frame's: the header row is 80 px at every scale.
  expect((await box(page.locator('.header'))).height).toBe(80);
});

test("draws the owner's icon in every card's header that has one", async ({
  page,
  frame,
  openFrame,
}) => {
  const card = (
    id: string,
    kind: FrameCard['kind'],
    x: number,
    y: number,
    w: number,
    h: number,
    entity?: string,
  ): FrameCard => ({ id, kind, entity, x, y, w, h, icon: 'flower-2' });

  layout(frame, {
    tabs: [
      {
        id: 'icons',
        title: 'Icons',
        areaChips: false,
        pages: [
          {
            cards: [
              card('dial', 'entity', 0, 1, 5, 4, 'climate.thermostat'),
              card('bar', 'entity', 5, 1, 3, 4, 'light.island'),
              card('hours', 'weather-hourly', 8, 1, 8, 3),
              card('todos', 'todos', 8, 4, 4, 3),
              card('garage', 'entity', 12, 4, 3, 2, 'cover.garage'),
              card('row', 'entity', 0, 5, 6, 2, 'climate.thermostat'),
              card('sensor', 'entity', 0, 7, 5, 2, 'sensor.living_temperature'),
              card('small', 'entity', 5, 7, 3, 2, 'climate.thermostat'),
              card('slider', 'entity', 8, 7, 4, 2, 'light.kitchen_ceiling'),
            ],
          },
        ],
      },
    ],
  });
  await openFrame();
  await wake(page);

  const [flower] = FRAME_ICONS['flower-2'].node;
  const shape = `path[d="${flower?.[1].d ?? ''}"]`;
  const cells = page.locator('.grid-cell');

  await expect(cells).toHaveCount(9);
  await expect(page.locator('.weather-hours')).toBeVisible();

  for (const cell of await cells.all()) await expect(cell.locator(shape)).toHaveCount(1);
});

test("centers a tab's cards in the space they leave, by half a cell when it's odd", async ({
  page,
  frame,
  openFrame,
}) => {
  // Six 5 by 4 cards, 15 columns by 8 rows: half a column and half a row to spare on each side.
  const cards = [0, 5, 10].flatMap((x) =>
    [1, 5].map((y): FrameCard => ({ id: `clock-${x}-${y}`, kind: 'clock', x, y, w: 5, h: 4 })),
  );

  const tab = { id: 'systems', title: 'Systems', areaChips: false, pages: [{ cards }] };

  layout(frame, { tabs: [tab] });
  await openFrame();
  await wake(page);

  const first = page.locator('.grid-cell').first();
  const last = page.locator('.grid-cell').last();

  await expect(page.locator('.grid-cell')).toHaveCount(6);
  expect(await box(first)).toMatchObject({ x: 0, y: 80, width: 400, height: 320 });

  layout(frame, { tabs: [{ ...tab, center: true }] });
  await expect.poll(async () => (await box(first)).x).toBe(40);
  expect(await box(first)).toMatchObject({ x: 40, y: 120, width: 400, height: 320 });
  expect(await box(last)).toMatchObject({ x: 840, y: 440, width: 400, height: 320 });

  // Under the area chips, in their 79 by 72 cells: an 8 by 3 thermostat moves 4 columns and 3 rows.
  layout(frame, {
    tabs: [
      {
        id: 'home',
        title: 'Home',
        areaChips: true,
        center: true,
        pages: [
          {
            cards: [
              {
                id: 'thermostat',
                kind: 'entity',
                entity: 'climate.thermostat',
                x: 0,
                y: 1,
                w: 8,
                h: 3,
              },
            ],
          },
        ],
      },
    ],
  });
  await expect(page.getByRole('group', { name: 'Rooms' })).toBeVisible();
  await expect
    .poll(async () => box(first))
    .toMatchObject({ x: 8 + 4 * 79, y: 144 + 3 * 72, width: 8 * 79, height: 3 * 72 });
});

test('under the room chips, the page dots sit in the middle of the gap above the cards', async ({
  page,
  frame,
  openFrame,
}) => {
  const thermostat = { id: 'thermostat', kind: 'entity', entity: 'climate.thermostat' } as const;

  layout(frame, {
    tabs: [
      {
        id: 'home',
        title: 'Home',
        areaChips: true,
        pages: [
          { cards: [{ ...thermostat, x: 0, y: 1, w: 8, h: 3 }] },
          { cards: [{ id: 'clock', kind: 'clock', x: 0, y: 1, w: 5, h: 3 }] },
        ],
      },
    ],
  });
  await openFrame();
  await wake(page);

  const [chips, dot, card] = await Promise.all([
    page.getByRole('group', { name: 'Rooms' }).boundingBox(),
    page.locator('.page-dot').first().boundingBox(),
    page.locator('.grid-cell > *').first().boundingBox(),
  ]);

  if (!chips || !dot || !card) throw new Error('The chips, a page dot and a card should all show.');

  const above = dot.y - (chips.y + chips.height);
  const below = card.y - (dot.y + dot.height);

  // Clear of both, and as far from each.
  expect(above).toBeGreaterThanOrEqual(8);
  expect(Math.abs(above - below)).toBeLessThanOrEqual(1);
});

test("swipes through a tab's pages, then on to the next tab, with dots for its pages", async ({
  page,
  frame,
  openFrame,
  throttle,
}) => {
  layout(frame, {
    tabs: [
      {
        id: 'paged',
        title: 'Paged',
        areaChips: false,
        pages: [
          { cards: [{ id: 'clock', kind: 'clock', x: 0, y: 1, w: 5, h: 3 }] },
          { cards: [{ id: 'todos', kind: 'todos', x: 0, y: 1, w: 6, h: 6 }] },
        ],
      },
      ...DEFAULT_FRAME_LAYOUT.tabs,
    ],
  });
  await openFrame();
  await wake(page);

  const nav = page.getByRole('navigation', { name: 'Views' });
  const dots = page.locator('.page-dots');

  const on = () =>
    dots
      .locator('.page-dot')
      .evaluateAll((all) => all.findIndex((dot) => dot.classList.contains('is-on')));

  // Over the empty part of the page, right to left: the next page.
  const swipe = (from: number, to: number) =>
    moveTouches(page, [{ from: { x: from, y: 600 }, to: { x: to, y: 610 } }]);

  await expect(dots.locator('.page-dot')).toHaveCount(2);
  expect(await on()).toBe(0);
  await expect(page.locator('.clock')).toBeVisible();

  await swipe(1000, 600);
  await expect(page.locator('.card.todos')).toBeVisible();
  expect(await on()).toBe(1);

  // Past the last page, the next tab's first, which has one page and so no dots.
  await swipe(1000, 600);
  await expect(nav.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-current', 'page');
  await expect(dots).toHaveCount(0);

  // Back before its first page: the previous tab's last, from over Today's to-do list, which
  // scrolls up and down but leaves a sideways move to the frame. On a slow CPU, as on the board,
  // the browser has time to take the move for a scroll of the list if the list let it.
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(document.elementFromPoint(600, 600)?.closest('.card-scroll'))),
    )
    .toBe(true);

  const slow = await throttle(20);

  await swipe(600, 1000);
  await slow.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await expect(nav.getByRole('button', { name: 'Paged' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.card.todos')).toBeVisible();
  expect(await on()).toBe(1);

  // A tab tapped opens on its first page.
  await nav.getByRole('button', { name: 'Today' }).tap();
  await nav.getByRole('button', { name: 'Paged' }).tap();
  expect(await on()).toBe(0);
});
