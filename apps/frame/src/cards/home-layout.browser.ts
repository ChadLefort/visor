import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { DEFAULT_FRAME_LAYOUT } from '@visor/frame-shared/wire/frame';
import type { FrameCard } from '@visor/frame-shared/wire/frame';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';
import { fixtureHome } from '../testing/sections.fixture';

test.use(FRAME_SCREEN);

const DOOR = 'camera.front_gate_doorbell';

const OFFICE = new Set([
  'light.kitchen_ceiling',
  'cover.study_desk',
  'sensor.living_temperature',
  'sensor.living_humidity',
]);

const card = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  entity: string,
): FrameCard => ({
  id,
  kind: entity.startsWith('camera.') ? 'camera' : 'entity',
  entity,
  x,
  y,
  w,
  h,
});

const CARDS = [
  card('thermostat', 0, 1, 6, 9, 'climate.thermostat'),
  card('light', 6, 1, 5, 2, 'light.kitchen_ceiling'),
  card('cover', 11, 1, 5, 2, 'cover.study_desk'),
  card('camera', 6, 3, 5, 7, DOOR),
  card('temperature', 11, 3, 5, 2, 'sensor.living_temperature'),
  card('humidity', 11, 5, 5, 2, 'sensor.living_humidity'),
];

test('lays a full Home tab out with one header on every card and the controls 12 px under it', async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [{ id: 'home', title: 'Home', areaChips: true, pages: [{ cards: CARDS }] }],
  });
  frame.push('cameras', [{ id: DOOR, name: 'Front Gate Doorbell' }]);

  const home = fixtureHome();

  frame.push('home', {
    ...home,
    entities: home.entities.map((entity) => {
      const office = OFFICE.has(entity.id) ? { ...entity, area: 'office' } : entity;

      if (entity.id === 'sensor.living_temperature') return { ...office, state: '71.42' };

      return entity.id === 'sensor.living_humidity' ? { ...office, state: '50.9' } : office;
    }),
  });
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
  await expect(page.locator('.grid-cell')).toHaveCount(CARDS.length);
  await expect(page.locator('.climate-dial')).toBeVisible();

  const measured = await page.locator('.grid-cell > *').evaluateAll((cards) =>
    cards.map((element) => {
      const at = element.getBoundingClientRect();
      const box = element.querySelector('.card-head .tile-icon')?.getBoundingClientRect();
      const glyph = element.querySelector('.card-head .tile-icon svg')?.getBoundingClientRect();
      const name = element.querySelector('.card-head .tile-name');
      const title = name?.getBoundingClientRect();
      const head = element.querySelector('.card-head')?.getBoundingClientRect();
      const row = element.querySelector('.card-control')?.getBoundingClientRect();

      const status = element
        .querySelector('.card-title-block > :not(.tile-name)')
        ?.getBoundingClientRect();

      const covers = [...element.querySelectorAll('.cover-button')].map((button) => ({
        hit: button.getBoundingClientRect().toJSON(),
        box: button.querySelector('.cover-box')?.getBoundingClientRect().toJSON(),
        glyph: button.querySelector('svg')?.getBoundingClientRect().toJSON(),
        radius: getComputedStyle(button.querySelector('.cover-box') ?? button).borderRadius,
        surface: getComputedStyle(button.querySelector('.cover-box') ?? button).backgroundColor,
      }));

      const icon = element.querySelector('.card-head .tile-icon');

      return {
        card: { width: at.width, height: at.height, bottom: at.bottom },
        box: box && { x: box.x - at.x, y: box.y - at.y, width: box.width, height: box.height },
        glyph: glyph && { width: glyph.width, height: glyph.height },
        title: title && {
          x: title.x - at.x,
          top: title.y - at.y,
          middle: title.y + title.height / 2 - at.y,
          font: name && getComputedStyle(name).fontSize,
        },
        radius: icon && getComputedStyle(icon).borderRadius,
        head: box &&
          title && {
            titleTop: title.top - box.top,
            titleCenter: title.top + title.height / 2 - (box.top + box.height / 2),
            statusLeft: status ? status.left - title.left : undefined,
            statusBottom: status ? box.bottom - status.bottom : undefined,
          },
        row: head && row && { gap: row.y - head.bottom },
        covers,
        coverBottom: at.bottom,
      };
    }),
  );

  const byId = Object.fromEntries(CARDS.map(({ id }, index) => [id, measured[index]]));

  console.log(`Full Home measurements: ${JSON.stringify(byId)}`);

  for (const id of ['light', 'cover', 'temperature', 'humidity']) {
    expect(byId[id]?.card.height).toBe(128);
  }

  const [first] = measured;

  for (const card of measured) {
    expect(card.box).toEqual({ ...first?.box, width: 48, height: 48 });
    expect(card.glyph).toEqual({ width: 24, height: 24 });
    expect(card.title?.x).toBe(first?.title?.x);
    expect(card.title?.font).toBe(first?.title?.font);
  }

  for (const [index, card] of measured.entries()) {
    console.log(`Full Home ${CARDS[index]?.id} head: ${JSON.stringify(card.head)}`);

    if (card.head?.statusLeft === undefined) {
      expect(['thermostat', 'camera']).toContain(CARDS[index]?.id);
      expect(Math.abs(card.head?.titleCenter ?? 99)).toBeLessThanOrEqual(2);
      continue;
    }

    expect(Math.abs(card.head.titleTop)).toBeLessThanOrEqual(2);
    expect(Math.abs(card.head.statusLeft)).toBeLessThanOrEqual(1);
    expect(card.head.statusBottom ?? -1).toBeGreaterThanOrEqual(0);
  }

  await expect(page.locator('.sensor-card .card-status')).toHaveText(['71.4°', '50.9%']);

  const sensors = await Promise.all(
    ['temperature', 'humidity'].map(async (id) => {
      const sensor = page.locator('.grid-cell > *').nth(CARDS.findIndex((one) => one.id === id));

      return {
        id,
        shape: await sensor.evaluate((element) => {
          const at = element.getBoundingClientRect();

          const box = (selector: string) =>
            element.querySelector(selector)?.getBoundingClientRect();

          const [title, value, graph] = [
            box('.card-head .tile-name'),
            box('.card-status'),
            box('.sensor-graph'),
          ];

          return {
            card: at.toJSON(),
            title: title?.toJSON(),
            valueGap: value && title ? value.top - title.bottom : undefined,
            textRight: Math.max(title?.right ?? 0, value?.right ?? 0),
            graph: graph?.toJSON(),
            controls: element.querySelectorAll('.card-control').length,
          };
        }),
      };
    }),
  );

  for (const { id, shape } of sensors) {
    console.log(`Full Home ${id}: ${JSON.stringify(shape)}`);

    const graph = shape.graph;

    expect(Math.abs(shape.valueGap ?? 99)).toBeLessThanOrEqual(4);
    expect(graph?.left ?? 0).toBeGreaterThan(shape.textRight ?? 0);
    expect((graph?.top ?? 0) - shape.card.top).toBeLessThanOrEqual(shape.card.height * 0.3);
    expect(graph?.right).toBe(shape.card.right - 1);
    expect(graph?.bottom).toBe(shape.card.bottom - 1);
    expect(shape.controls).toBe(0);
  }

  expect(byId.light?.row?.gap).toBe(12);
  expect(byId.cover?.row?.gap).toBe(12);

  const covers = byId.cover?.covers ?? [];

  expect(covers).toHaveLength(3);

  const bottomGap = (byId.cover?.coverBottom ?? 0) - 1 - (covers[0]?.box?.bottom ?? 0);

  console.log(`Full Home cover bottom gap: ${bottomGap} px`);
  expect(bottomGap).toBeGreaterThanOrEqual(12);

  for (const [index, cover] of covers.entries()) {
    expect(cover.box?.height).toBe(40);
    expect(cover.box?.width ?? 0).toBeCloseTo(covers[0]?.box?.width ?? -1, 0);
    expect(cover.box?.width ?? 0).toBeGreaterThan(40);
    expect(cover.hit.height).toBe(48);
    expect([cover.glyph?.width, cover.glyph?.height]).toEqual([24, 24]);
    expect(cover.radius).toBe(byId.cover?.radius);
    expect(byId.cover.coverBottom - (cover.box?.bottom ?? 0)).toBeGreaterThanOrEqual(12);

    const next = covers[index + 1];

    if (next) expect((next.box?.x ?? 0) - (cover.box?.right ?? 0)).toBeCloseTo(10, 0);
  }

  const coverCard = page.locator('.grid-cell > *').nth(2);

  const iconLeft = await coverCard
    .locator('.card-head .tile-icon')
    .evaluate((icon) => icon.getBoundingClientRect().x);

  expect(covers[0]?.box?.x).toBe(iconLeft);

  const trackTop = await page
    .locator('.light-track-bar')
    .evaluate((bar) => bar.getBoundingClientRect().top);

  console.log(`Full Home light track top ${trackTop}, cover buttons top ${covers[0]?.box?.top}`);
  expect(trackTop).toBe(covers[0]?.box?.top);

  const surface = await coverCard
    .locator('.card-head .tile-icon')
    .evaluate((icon) => getComputedStyle(icon).backgroundColor);

  for (const cover of covers) expect(cover.surface).toBe(surface);

  const directory = process.env.FRAME_SHEETS;

  if (directory) {
    await mkdir(directory, { recursive: true });
    await page.screenshot({ path: join(directory, 'home-layout.png') });
  }
});

test("packs the office's cards from the first cell when its chip is picked", async ({
  page,
  frame,
  openFrame,
}) => {
  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [{ id: 'home', title: 'Home', areaChips: true, pages: [{ cards: CARDS }] }],
  });
  frame.push('cameras', [{ id: DOOR, name: 'Front Gate Doorbell', area: 'home' }]);

  const home = fixtureHome();

  frame.push('home', {
    ...home,
    areas: [...home.areas, { id: 'home', name: 'Home' }],
    entities: home.entities.map((entity) =>
      OFFICE.has(entity.id)
        ? { ...entity, area: 'office' }
        : entity.id === 'climate.thermostat'
          ? { ...entity, area: 'home' }
          : entity,
    ),
  });
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('group', { name: 'Rooms' }).getByRole('button', { name: 'Office' }).tap();
  await expect(page.locator('.grid-cell')).toHaveCount(4);

  const places = await page.locator('.grid-cell > *').evaluateAll((cards) =>
    cards.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();

      return [
        element.getAttribute('aria-label') ?? element.querySelector('.tile-name')?.textContent,
        x,
        y,
        width,
        height,
      ];
    }),
  );

  console.log(`Full Home office packed: ${JSON.stringify(places)}`);

  expect(places).toEqual([
    ['Kitchen ceiling', 16, 152, 379, 128],
    ['Study Desk', 16 + 5 * 79, 152, 379, 128],
    ['Temperature', 16 + 10 * 79, 152, 379, 128],
    ['Humidity', 16, 152 + 2 * 72, 379, 128],
  ]);
  await expect(page.locator('.page-dots')).toHaveCount(0);

  await page.getByRole('group', { name: 'Rooms' }).getByRole('button', { name: 'Home' }).tap();
  await expect(page.locator('.grid-cell')).toHaveCount(2);

  const homePlaces = await page.locator('.grid-cell > *').evaluateAll((cards) =>
    cards.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();

      return [element.getAttribute('aria-label'), x, y, width, height];
    }),
  );

  console.log(`Full Home home packed: ${JSON.stringify(homePlaces)}`);
  expect(homePlaces).toEqual([
    ['Thermostat', 16, 152, 6 * 79 - 16, 9 * 72 - 16],
    ['Front Gate Doorbell', 16 + 6 * 79, 152, 5 * 79 - 16, 7 * 72 - 16],
  ]);
});
