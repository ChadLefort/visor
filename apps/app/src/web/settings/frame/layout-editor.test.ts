import { describe, expect, test } from 'bun:test';

import { DEFAULT_FRAME_LAYOUT, FrameLayoutSchema } from '@visor/shared/frame/frame';
import type { FrameCard } from '@visor/shared/frame/frame';
import { centerOffset, firstRow } from '@visor/shared/frame/frame-layout';
import { overlaps } from '@visor/shared/grid/grid';
import * as z from 'zod/mini';

import {
  addCard,
  addTab,
  cardPresets,
  cardVariant,
  changeTab,
  clockLabel,
  dragCard,
  dropCard,
  IDLE_SCREEN,
  moveTabs,
  removeTab,
  screenCards,
  withCards,
} from './layout-editor';

const layout = () => z.parse(FrameLayoutSchema, DEFAULT_FRAME_LAYOUT);

const card = (overrides: Partial<FrameCard>): FrameCard => ({
  id: 'c',
  kind: 'entity',
  entity: 'climate.hall',
  x: 0,
  y: 1,
  w: 3,
  h: 2,
  ...overrides,
});

describe('the grid editor', () => {
  test('moves and resizes a card by cells, inside the grid and below the header', () => {
    const nudge = (
      moved: FrameCard,
      by: { dx: number; dy: number },
      mode: 'move' | 'resize',
      idle = false,
    ) => dragCard([moved], moved, by, mode, { idle, center: false });

    expect(nudge(card({}), { dx: 0, dy: -1 }, 'move')).toMatchObject({ x: 0, y: 1 });
    expect(nudge(card({}), { dx: 0, dy: -1 }, 'move', true)).toMatchObject({ y: 0 });
    expect(nudge(card({ x: 14 }), { dx: 5, dy: 0 }, 'move')).toMatchObject({ x: 13 });
    expect(nudge(card({ x: 13 }), { dx: 2, dy: 0 }, 'resize')).toMatchObject({ x: 13, w: 3 });
    expect(nudge(card({}), { dx: -5, dy: 1 }, 'resize')).toMatchObject({ w: 1, h: 3 });
  });

  test('adds a card at its size where there is room, or over the others when there is none', () => {
    const today = screenCards(layout(), 'today');

    expect(addCard([], { kind: 'entity', entity: 'climate.hall' }, false)).toMatchObject({
      id: 'climate.hall',
      x: 0,
      y: 1,
      w: 6,
      h: 4,
    });
    expect(addCard(today, { kind: 'needs' }, false)).toBeUndefined();

    const crowded = [
      { ...card({ id: 'big', w: 16, h: 7 }) },
      { ...card({ id: 'row', y: 8, w: 16, h: 2 }) },
    ];

    expect(addCard(crowded, { kind: 'needs' }, false)).toBeUndefined();

    expect(addCard([card({ id: 'big', w: 16, h: 7 })], { kind: 'needs' }, false)).toMatchObject({
      x: 0,
      y: 8,
      w: 1,
      h: 1,
    });
    expect(addCard([card({ id: 'big', w: 16, h: 6 })], { kind: 'needs' }, false)).toMatchObject({
      x: 0,
      y: 7,
      w: 4,
      h: 3,
    });
    expect(addCard([], { kind: 'clock' }, true)).toMatchObject({ y: 0 });
  });

  test('offers the sizes where a card changes what it shows, and says what that is', () => {
    expect(cardPresets(card({})).map(({ w, h }) => [w, h])).toEqual([
      [3, 2],
      [6, 2],
      [6, 5],
    ]);
    expect(cardVariant(card({ w: 6, h: 5 }))).toBe('Dial and modes');
    expect(cardVariant(card({ w: 6, h: 2 }))).toBe('Minus, target, plus');
    expect(cardVariant(card({ entity: 'sensor.out', w: 5 }))).toBe('Value and 24 h graph');
    expect(cardVariant(card({ kind: 'camera', entity: 'camera.door', w: 6, h: 4 }))).toBe(
      'Live video',
    );
    expect(cardVariant(card({ kind: 'containers', w: 4, h: 5 }))).toBe('About 5 rows');
  });

  test('replaces one screen’s cards, including the idle photos’', () => {
    const next = withCards(layout(), IDLE_SCREEN, []);

    expect(next.idle).toEqual([]);
    expect(screenCards(withCards(layout(), 'home', [card({})]), 'home')).toEqual([card({})]);
  });
});

test('reads night times as 12-hour clock times', () => {
  expect(clockLabel('22:00')).toBe('10 PM');
  expect(clockLabel('07:30')).toBe('7:30 AM');
  expect(clockLabel('00:00')).toBe('12 AM');
  expect(clockLabel('12:15')).toBe('12:15 PM');
});

describe('the screen strip', () => {
  test('adds, renames, reorders and removes tabs, always keeping one', () => {
    const added = addTab(addTab(layout()));

    expect(added.tabs.map((tab) => tab.id)).toEqual([
      'today',
      'calendar',
      'home',
      'weather',
      'tab-1',
      'tab-2',
    ]);
    expect(changeTab(added, 'tab-1', { title: 'Cameras' }).tabs[4]?.title).toBe('Cameras');

    const ids = (moved: ReturnType<typeof layout>) => moved.tabs.map((tab) => tab.id);

    expect(ids(moveTabs(added, new Set(['weather']), 'today', 'before'))).toEqual([
      'weather',
      'today',
      'calendar',
      'home',
      'tab-1',
      'tab-2',
    ]);
    expect(ids(moveTabs(added, new Set(['today']), 'tab-2', 'after'))).toEqual([
      'calendar',
      'home',
      'weather',
      'tab-1',
      'tab-2',
      'today',
    ]);

    const one = { ...layout(), tabs: layout().tabs.slice(0, 1) };

    expect(removeTab(one, 'today').tabs).toHaveLength(1);
    expect(removeTab(added, 'home').tabs.map((tab) => tab.id)).not.toContain('home');
  });
});

describe('dragCard', () => {
  // Home as the fixture has it: rows 1 to 7 of 1 to 9, so centered it draws a row lower.
  const home = [
    card({ id: 'thermostat', x: 0, y: 1, w: 6, h: 7 }),
    card({ id: 'lights', x: 12, y: 1, w: 4, h: 3 }),
    card({ id: 'desk', x: 6, y: 5, w: 4, h: 2 }),
  ];

  const desk = home[2] ?? card({});
  const centered = { idle: false, center: true };

  test("moves and resizes by whole cells, as the keys do, on a page that isn't centered", () => {
    const plain = { idle: false, center: false };

    expect(dragCard(home, desk, { dx: 0.6, dy: 2.4 }, 'move', plain)).toMatchObject({ x: 7, y: 7 });
    expect(dragCard(home, desk, { dx: 1, dy: 1 }, 'resize', plain)).toMatchObject({ w: 5, h: 3 });
  });

  test('stays put until the pointer moves', () => {
    expect(dragCard(home, desk, { dx: 0, dy: 0 }, 'move', centered)).toEqual(desk);
    expect(dragCard(home, desk, { dx: 0, dy: 0 }, 'resize', centered)).toEqual(desk);
  });

  test('on a centered page, lands where the block draws it nearest the pointer', () => {
    // Three rows down is past the stage: row 8, where the block moves up to fill the grid, is nearest.
    expect(dragCard(home, desk, { dx: 0, dy: 3 }, 'move', centered)).toMatchObject({ x: 6, y: 8 });
    expect(dragCard(home, desk, { dx: 1, dy: 0 }, 'move', centered)).toMatchObject({ x: 7, y: 5 });
    // Its corner three rows down: 5 tall reaches the grid's bottom, drawn there.
    expect(dragCard(home, desk, { dx: 0, dy: 3 }, 'resize', centered)).toMatchObject({
      w: 4,
      h: 5,
    });
  });

  test('a card alone on a centered page always draws in the middle, so it stays', () => {
    const alone = card({ id: 'alone', x: 6, y: 4, w: 4, h: 3 });

    expect(dragCard([alone], alone, { dx: 3, dy: 2 }, 'move', centered)).toEqual(alone);
  });
});

describe('dropCard', () => {
  const clock = { id: 'clock', kind: 'clock', x: 0, y: 0, w: 4, h: 2 } as const;
  const thermostat = { id: 'thermostat', kind: 'clock', x: 0, y: 1, w: 4, h: 3 } as const;

  test('off a centered page, the dropped cell is the place, if it is free', () => {
    const options = { idle: false, center: false };

    expect(dropCard([thermostat], clock, { x: 10, y: 2 }, options)).toMatchObject({ x: 10, y: 2 });
    expect(dropCard([thermostat], clock, { x: 1, y: 2 }, options)).toBeUndefined();
  });

  test('on a centered page, the new card shows at the dropped cell once the block centers', () => {
    const placed = dropCard([thermostat], clock, { x: 11, y: 4 }, { idle: false, center: true });

    if (!placed) throw new Error('A free place should be found.');

    const offset = centerOffset([thermostat, placed], firstRow(false));

    expect(Math.abs(placed.x + offset.x - 11)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(placed.y + offset.y - 4)).toBeLessThanOrEqual(0.5);
    expect(overlaps(placed, thermostat)).toBe(false);
  });
});
