import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Page } from '@playwright/test';
import {
  DEFAULT_FRAME_LAYOUT,
  FRAME_GRID,
  type FrameCard,
  type FrameEntity,
} from '@visor/shared/frame';
import { findSpot } from '@visor/shared/frame-layout';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';
import { fixtureHome, fixtureSheetEntities } from '../testing/sections.fixture';

test.use(FRAME_SCREEN);

type Size = readonly [w: number, h: number];

/**
 * The sizes every card is drawn at: the smallest and largest, and each variant's threshold with a
 * step either side (thermostat 4 to 6 wide and 3 to 5 high, sensor 4 to 6 wide, light 3 to 5 high,
 * weather now 3 to 5 wide with 2 to 4 and 5 to 7 high, media 5 to 7 wide).
 */
const SIZES: readonly Size[] = [
  [3, 2],
  [4, 2],
  [5, 2],
  [6, 2],
  [7, 2],
  [16, 2],
  [3, 3],
  [4, 3],
  [5, 3],
  [6, 3],
  [3, 4],
  [4, 4],
  [5, 4],
  [6, 4],
  [3, 5],
  [4, 5],
  [5, 5],
  [8, 5],
  [3, 6],
  [4, 6],
  [5, 6],
  [7, 6],
  [4, 7],
  [3, 9],
  [6, 9],
  [16, 9],
];

type Kind = {
  name: string;
  card: Pick<FrameCard, 'kind' | 'entity' | 'controls' | 'system'>;
  idle?: true;
  /** Entities beside the fixture home's, for a kind it doesn't have. */
  adds?: FrameEntity;
};

// A robot vacuum with two routines, which the fixture home doesn't have.
const VACUUM: FrameEntity = {
  id: 'vacuum.scooter',
  kind: 'vacuum',
  name: 'Scooter',
  state: 'docked',
  sensitive: false,
  battery: 100,
  routines: [
    { id: 'button.scooter_after_lunch', name: 'After Lunch', icon: 'utensils' },
    { id: 'button.scooter_feeding_area', name: 'Feeding Area', icon: 'cat' },
  ],
};

const entity = (name: string, id: string): Kind => ({ name, card: { kind: 'entity', entity: id } });

// The smaller kinds with sheets that the fixture home doesn't have.
const sheetKind = (name: string, id: string): Kind => ({
  ...entity(name, id),
  adds: fixtureSheetEntities().find((item) => item.id === id),
});

const KINDS: readonly Kind[] = [
  { name: 'needs', card: { kind: 'needs' } },
  { name: 'events', card: { kind: 'events' } },
  { name: 'working', card: { kind: 'working' } },
  { name: 'todos', card: { kind: 'todos' } },
  { name: 'clock', card: { kind: 'clock' } },
  { name: 'weather-now', card: { kind: 'weather-now' } },
  { name: 'weather-hourly', card: { kind: 'weather-hourly' } },
  { name: 'weather-daily', card: { kind: 'weather-daily' } },
  entity('thermostat', 'climate.thermostat'),
  entity('light', 'light.kitchen_ceiling'),
  entity('light-off', 'light.living_lamp'),
  entity('switch', 'switch.fan'),
  entity('lock', 'lock.front_door'),
  entity('cover', 'cover.garage'),
  entity('cover-position', 'cover.living_blinds'),
  entity('fan', 'fan.bedroom'),
  entity('media', 'media.kitchen'),
  entity('scene', 'scene.night'),
  entity('sensor', 'sensor.living_temperature'),
  entity('binary-sensor', 'binary_sensor.back_door'),
  sheetKind('alarm', 'alarm.home'),
  sheetKind('person', 'person.resident'),
  { ...entity('vacuum', VACUUM.id), adds: VACUUM },
  {
    name: 'vacuum-buttons',
    card: { kind: 'entity', entity: VACUUM.id, controls: true },
    adds: VACUUM,
  },
  { name: 'server', card: { kind: 'server', system: 'atlas' } },
  { name: 'server-down', card: { kind: 'server', system: 'corezero' } },
  { name: 'containers', card: { kind: 'containers' } },
  { name: 'idle-clock', card: { kind: 'clock' }, idle: true },
  { name: 'idle-weather', card: { kind: 'weather-now' }, idle: true },
  { name: 'idle-events', card: { kind: 'events' }, idle: true },
  { name: 'idle-todos', card: { kind: 'todos' }, idle: true },
  { name: 'idle-needs', card: { kind: 'needs' }, idle: true },
];

/** The sizes packed onto as few screens as hold them, largest first, below a tab's header. */
const screensOf = (kind: Kind) => {
  const top = kind.idle ? 0 : 1;
  const left = [...SIZES].sort(([aw, ah], [bw, bh]) => bw * bh - aw * ah);
  const screens: FrameCard[][] = [];

  while (left.length) {
    const cards: FrameCard[] = [];

    for (const [w, h] of [...left]) {
      const spot = findSpot(cards, { w, h }, top);

      if (!spot || spot.y + h > FRAME_GRID.rows) continue;

      cards.push({ ...kind.card, id: `${w}x${h}`, ...spot, w, h });
      left.splice(left.indexOf(left.find(([x, y]) => x === w && y === h) ?? [0, 0]), 1);
    }

    screens.push(cards);
  }

  return screens;
};

/** Text that may shorten with an ellipsis: names and titles, never values, times or labels. */
const NAMES =
  '.tile-name, .row-title, .todo-title, .need-title, .tile-label, .media-title, .routine-name, .day-block, .next-title, .next-then, .sv-name, .sv-os, .sv-meter-label, .sv-busy-name span';

/**
 * What's wrong with each card on screen: an element outside the card's padding box, text or
 * controls over each other, text clipped or cut short other than a name, a tap target under
 * 48 px. A card-wide tap surface (`.tile-tap`) may lie under the card's other controls.
 */
const problems = (page: Page, selector: string, names: string, sizes: string[]) =>
  page.evaluate(
    ({ selector, names, sizes }) => {
      type Box = { left: number; top: number; right: number; bottom: number };

      const found: string[] = [];

      const shown = (element: Element) => {
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();

        return style.visibility !== 'hidden' && box.width > 0 && box.height > 0;
      };

      const label = (element: Element) =>
        element.getAttribute('aria-label') ??
        `${element.tagName.toLowerCase()}.${[...element.classList].join('.')} "${(element.textContent ?? '').trim().slice(0, 24)}"`;

      const outside = (inner: Box, outer: Box, slack = 0.5) =>
        inner.left < outer.left - slack ||
        inner.top < outer.top - slack ||
        inner.right > outer.right + slack ||
        inner.bottom > outer.bottom + slack;

      const overlap = (a: Box, b: Box) =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

      // Scrolled lists may hide what's below their fold; that's scrolling, not clipping. Over the
      // photos a list shows the rows that fit whole and wraps the rest past its edge.
      const scroller = (element: Element) => {
        for (let at = element.parentElement; at; at = at.parentElement) {
          const { overflowY } = getComputedStyle(at);

          if (overflowY === 'auto' || overflowY === 'scroll' || at.matches('.widget-rows'))
            return at;
        }

        return undefined;
      };

      for (const [index, card] of [...document.querySelectorAll(selector)].entries()) {
        const id = sizes[index] ?? '?';
        const outer = card.getBoundingClientRect();
        const style = getComputedStyle(card);

        const padding = {
          left: outer.left + Number.parseFloat(style.borderLeftWidth),
          top: outer.top + Number.parseFloat(style.borderTopWidth),
          right: outer.right - Number.parseFloat(style.borderRightWidth),
          bottom: outer.bottom - Number.parseFloat(style.borderBottomWidth),
        };

        const texts: { element: Element; box: Box }[] = [];
        const controls: { element: Element; box: Box }[] = [];

        for (const element of card.querySelectorAll('*')) {
          if (!shown(element) || element.parentElement?.closest('svg')) continue;

          const box = element.getBoundingClientRect();
          const list = scroller(element);
          const folded = list && card.contains(list) && outside(box, list.getBoundingClientRect());

          if (!folded && outside(box, padding))
            found.push(`${id}: ${label(element)} leaves the card`);

          if (element.matches('button, a[href], [role="slider"], label:has(input)')) {
            if (!folded && (box.width < 47.5 || box.height < 47.5))
              found.push(
                `${id}: ${label(element)} is ${Math.round(box.width)} by ${Math.round(box.height)}`,
              );

            // A whole-card tap lies under or over everything on its card.
            if (!element.matches('.tile-tap, .weather-open')) controls.push({ element, box });
          }

          const own = [...element.childNodes].filter(
            (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
          );

          if (!own.length || folded) continue;

          const range = document.createRange();

          range.selectNodeContents(element);

          const glyphs = range.getBoundingClientRect();
          const size = Number.parseFloat(getComputedStyle(element).fontSize);

          const cut =
            getComputedStyle(element).textOverflow === 'ellipsis' &&
            element.scrollWidth > element.clientWidth + 1;

          if (cut && !element.matches(names)) found.push(`${id}: ${label(element)} is cut short`);

          // A big number's glyphs may stand past a tight line height; only lines past the box count.
          const spills =
            glyphs.left < box.left - 1.5 ||
            glyphs.right > box.right + 1.5 ||
            glyphs.height > box.height + 0.5 * size;

          if (!cut && spills && !element.matches(names))
            found.push(`${id}: ${label(element)} spills out of its box`);

          // The text's own lines; a name cut short is its box, since the range runs on unclipped.
          const text = cut
            ? box
            : {
                left: glyphs.left,
                right: glyphs.right,
                top: Math.max(glyphs.top, box.top),
                bottom: Math.min(glyphs.bottom, box.bottom),
              };

          texts.push({ element, box: text });
        }

        const all = [...texts, ...controls];

        for (const [index, a] of all.entries())
          for (const b of all.slice(index + 1))
            if (
              !a.element.contains(b.element) &&
              !b.element.contains(a.element) &&
              overlap(a.box, b.box)
            )
              found.push(`${id}: ${label(a.element)} overlaps ${label(b.element)}`);
      }

      return found;
    },
    { selector, names, sizes },
  );

/** Waits until every card on screen has drawn, its lazy code too. */
const drawn = (page: Page, selector: string, count: number) =>
  expect
    .poll(() =>
      page.evaluate(
        ({ selector }) =>
          [...document.querySelectorAll(selector)].filter((card) => card.firstElementChild).length,
        { selector },
      ),
    )
    .toBe(count);

/** Each card's picture, side by side with its size, as one sheet. */
const contactSheet = async (page: Page, shots: { size: string; png: Buffer }[]) => {
  const sheet = await page.context().newPage();

  await sheet.setViewportSize({ width: 1600, height: 900 });
  await sheet.setContent(
    `<body style="margin:0;padding:16px;background:#111;color:#ccc;font:14px sans-serif;display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start">${shots
      .map(
        ({ size, png }) =>
          `<figure style="margin:0"><figcaption>${size}</figcaption><img style="zoom:0.5" src="data:image/png;base64,${png.toString('base64')}"></figure>`,
      )
      .join('')}</body>`,
  );

  const png = await sheet.screenshot({ fullPage: true });

  await sheet.close();

  return png;
};

for (const kind of KINDS)
  test(`draws ${kind.name} cards whole at every size`, async ({ page, frame, openFrame }) => {
    test.setTimeout(120_000);

    const screens = screensOf(kind);
    const cell = kind.idle ? '.widgets > *' : '.grid-cell';
    const card = kind.idle ? cell : `${cell} > *`;
    const shots: { size: string; png: Buffer }[] = [];
    const found: string[] = [];

    for (const [index, cards] of screens.entries()) {
      const tab = {
        id: 'sheet',
        title: 'Sheet',
        areaChips: false,
        pages: [{ cards: kind.idle ? [] : cards }],
      };

      frame.push('layout', {
        ...DEFAULT_FRAME_LAYOUT,
        tabs: [tab],
        idle: kind.idle ? cards : [],
      });

      if (index === 0) {
        if (kind.adds)
          frame.push('home', {
            ...fixtureHome(),
            entities: [...fixtureHome().entities, kind.adds],
          });

        await openFrame();
        await photoShown(page);

        if (!kind.idle) await page.getByRole('button', { name: 'Show today' }).tap();
      }

      // Cards draw in the layout's order, so each is known by its place.
      const sizes = cards.map(({ id }) => id);

      await expect(page.locator(cell)).toHaveCount(cards.length);

      if (!kind.idle) await drawn(page, cell, cards.length);

      await page.evaluate(() => document.fonts.ready);
      found.push(...(await problems(page, card, NAMES, sizes)));

      for (const [at, element] of (await page.locator(cell).all()).entries())
        shots.push({ size: sizes[at] ?? '', png: await element.screenshot() });
    }

    const png = await contactSheet(page, shots);
    const folder = process.env.FRAME_SHEETS;

    await test.info().attach(`${kind.name}.png`, { body: png, contentType: 'image/png' });

    if (folder) {
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, `sheet-${kind.name}.png`), png);
    }

    expect(found).toEqual([]);
  });

test("lays every small entity card's header out as the light card's", async ({
  page,
  frame,
  openFrame,
}) => {
  const ids = [
    'light.kitchen_ceiling',
    'light.porch',
    'switch.fan',
    'lock.front_door',
    'cover.garage',
    'media.kitchen',
    'scene.night',
    'sensor.living_humidity',
    'binary_sensor.back_door',
  ];

  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [
      {
        id: 'small',
        title: 'Small',
        areaChips: false,
        pages: [
          {
            cards: ids.map((entity, index): FrameCard => ({
              id: entity,
              kind: 'entity',
              entity,
              x: (index % 4) * 4,
              y: 1 + Math.floor(index / 4) * 2,
              w: 4,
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
  await expect(page.locator('.grid-cell')).toHaveCount(ids.length);

  // Where the icon box and the name sit in each card, from its top left corner.
  const heads = await page.locator('.grid-cell > *').evaluateAll((cards) =>
    cards.map((card) => {
      const at = card.getBoundingClientRect();
      const icon = card.querySelector('.card-head .tile-icon')?.getBoundingClientRect();
      const name = card.querySelector('.card-head .tile-name')?.getBoundingClientRect();

      // A name with no status (a scene's) centres on the box; the rest sit at its top.
      const alone = card.querySelector('.card-head.is-alone') !== null;

      return icon && name
        ? [
            icon.x - at.x,
            icon.y - at.y,
            icon.width,
            icon.height,
            name.x - at.x,
            alone ? name.y + name.height / 2 - (icon.y + icon.height / 2) : name.y - icon.y,
          ]
        : undefined;
    }),
  );

  const [light] = heads;

  expect(light).toBeDefined();

  // The same box and name x on every card; each name at the box's top, or centred on it when
  // it stands alone.
  for (const head of heads) {
    expect(head?.slice(0, 5)).toEqual(light?.slice(0, 5));
    expect(Math.abs(head?.[5] ?? 99)).toBeLessThanOrEqual(1);
  }

  // Each control row starts where the light's track does, 12 px under the header. The sensors
  // hold a reading, not a control.
  const rows = await page
    .locator('.grid-cell > *:not(.sensor-card, .reading-card)')
    .evaluateAll((cards) =>
      cards.map((card) => {
        const at = card.getBoundingClientRect();
        const row = card.querySelector('.card-control')?.getBoundingClientRect();

        return row ? row.y - at.y : undefined;
      }),
    );

  const [track] = rows;

  expect(rows).toHaveLength(7);
  expect(track).toBeDefined();

  for (const row of rows) expect(row).toEqual(track);
});
