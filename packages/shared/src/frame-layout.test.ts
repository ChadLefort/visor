import { describe, expect, test } from 'bun:test';

import * as z from 'zod/mini';

import {
  DEFAULT_FRAME_LAYOUT,
  FRAME_LIGHT_STEPS,
  FRAME_LIMITS,
  type FrameCard,
  type FrameLayout,
  FrameLayoutSchema,
  FrameLightStepsSchema,
} from './frame';
import {
  centerOffset,
  clampCard,
  defaultCardSize,
  findSpot,
  FRAME_CENTER_CASES,
  FRAME_PACK_CASES,
  overlapping,
  packCards,
  packEntityCards,
  pinnedEntities,
  tidyCards,
  tidyLayout,
} from './frame-layout';

const card = (id: string, x: number, y: number, w: number, h: number): FrameCard => ({
  id,
  kind: 'clock',
  x,
  y,
  w,
  h,
});

const layout = (overrides: Partial<FrameLayout>): FrameLayout => ({
  scale: 'standard',
  photoFit: 'fit',
  tabs: [{ id: 'home', title: 'Home', areaChips: true, pages: [{ cards: [] }] }],
  idle: [],
  ...overrides,
});

describe('frame layout rules', () => {
  test('the default layout is already tidy, and its cards never overlap', () => {
    const tidy = tidyLayout(z.parse(FrameLayoutSchema, DEFAULT_FRAME_LAYOUT));

    expect(tidy).toEqual(DEFAULT_FRAME_LAYOUT);

    for (const tab of DEFAULT_FRAME_LAYOUT.tabs)
      for (const page of tab.pages) expect(overlapping(page.cards).size).toBe(0);
  });

  test('clamps a card inside the grid and below the header', () => {
    expect(clampCard(card('a', 15, 0, 4, 12), 1)).toMatchObject({ x: 12, y: 1, w: 4, h: 9 });
    expect(clampCard(card('a', 0, 0, 3, 3), 0)).toMatchObject({ x: 0, y: 0 });
  });

  test('finds the first free spot row by row, or none', () => {
    const cards = [card('a', 0, 1, 16, 4), card('b', 0, 5, 10, 5)];

    expect(findSpot(cards, { w: 6, h: 5 }, 1)).toEqual({ x: 10, y: 5 });
    expect(findSpot(cards, { w: 7, h: 1 }, 1)).toBeUndefined();
  });

  test('marks every card that overlaps another', () => {
    expect(
      overlapping([card('a', 0, 1, 4, 4), card('b', 3, 3, 2, 2), card('c', 8, 1, 2, 2)]),
    ).toEqual(new Set(['a', 'b']));
  });

  test('keeps only idle kinds over the photos, and caps pinned entities', () => {
    // Each entity a one-cell card, row by row under the header, so every one fits.
    const cells = (ids: string[]): FrameCard[] =>
      ids.map((entity, index) => ({
        id: entity,
        kind: 'entity',
        entity,
        x: index % 16,
        y: 1 + Math.floor(index / 16),
        w: 1,
        h: 1,
      }));

    const entities = Array.from(
      { length: FRAME_LIMITS.pinned + 2 },
      (_, index) => `light.l${index}`,
    );

    const tidy = tidyLayout(
      layout({
        tabs: [
          {
            id: 'a',
            title: 'A',
            areaChips: false,
            pages: [{ cards: cells(entities.slice(0, 40)) }],
          },
          {
            id: 'b',
            title: 'B',
            areaChips: false,
            pages: [{ cards: cells(entities.slice(40)) }],
          },
          { id: 'a', title: 'Again', areaChips: false, pages: [{ cards: [] }] },
        ],
        idle: [card('clock', 0, 0, 4, 2), { ...card('w', 5, 0, 3, 3), kind: 'weather-hourly' }],
      }),
    );

    expect(tidy.tabs.map((tab) => tab.id)).toEqual(['a', 'b']);
    expect(pinnedEntities(tidy)).toEqual(entities.slice(0, FRAME_LIMITS.pinned));
    expect(tidy.idle.map((item) => item.id)).toEqual(['clock']);
  });

  test("packs entities at their kind's size, smaller when space runs out", () => {
    expect(defaultCardSize('entity', 'climate.hall')).toEqual({ w: 6, h: 4 });
    expect(defaultCardSize('camera')).toEqual({ w: 6, h: 4 });

    const packed = packEntityCards(['climate.a', 'climate.b', 'switch.c'], () => ({ w: 16, h: 5 }));

    expect(packed.map(({ x, y, w, h }) => [x, y, w, h])).toEqual([
      [0, 1, 16, 5],
      [0, 6, 6, 4],
      [6, 6, 4, 2],
    ]);
  });

  test('keeps brightness steps on lights only', () => {
    const steps = [5, 20, 30, 60, 100];

    const cards = tidyCards(
      [
        { id: 'lamp', kind: 'entity', entity: 'light.lamp', steps, x: 0, y: 1, w: 3, h: 2 },
        { id: 'fan', kind: 'entity', entity: 'fan.attic', steps, x: 3, y: 1, w: 3, h: 2 },
      ],
      { idle: false },
    );

    expect(cards.map((card) => card.steps)).toEqual([steps, undefined]);
  });

  test('the idle timeout is one of the choices, 60 s when unset', () => {
    const parsed = (idleAfter: unknown) =>
      z.safeParse(FrameLayoutSchema, { ...DEFAULT_FRAME_LAYOUT, idleAfter }).success;

    for (const seconds of [0, 30, 60, 120, 300, 600]) expect(parsed(seconds)).toBe(true);

    for (const seconds of [15, 45, 90, -60, 60.5, '60', null]) expect(parsed(seconds)).toBe(false);

    const { idleAfter: _idleAfter, ...older } = DEFAULT_FRAME_LAYOUT;

    expect(tidyLayout(z.parse(FrameLayoutSchema, older)).idleAfter).toBe(60);
  });

  test("the panels' opacity and blur are whole numbers in range, today's look when unset", () => {
    const parsed = (fields: Record<string, unknown>) =>
      z.safeParse(FrameLayoutSchema, { ...DEFAULT_FRAME_LAYOUT, ...fields }).success;

    for (const panelOpacity of [0, 50, 74, 100]) expect(parsed({ panelOpacity })).toBe(true);

    for (const panelOpacity of [-1, 101, 74.5, '74', null])
      expect(parsed({ panelOpacity })).toBe(false);

    for (const panelBlur of [0, 12, 24]) expect(parsed({ panelBlur })).toBe(true);

    for (const panelBlur of [-2, 25, 8.5, '8', null]) expect(parsed({ panelBlur })).toBe(false);

    const { panelOpacity: _opacity, panelBlur: _blur, ...older } = DEFAULT_FRAME_LAYOUT;

    expect(tidyLayout(z.parse(FrameLayoutSchema, older))).toMatchObject({
      panelOpacity: 74,
      panelBlur: 0,
    });

    expect(
      tidyLayout(z.parse(FrameLayoutSchema, { ...older, panelOpacity: 40, panelBlur: 12 })),
    ).toMatchObject({ panelOpacity: 40, panelBlur: 12 });
  });

  test('brightness steps are five whole percentages going up', () => {
    const valid = (steps: unknown) => z.safeParse(FrameLightStepsSchema, steps).success;

    expect(valid([...FRAME_LIGHT_STEPS])).toBe(true);
    expect(valid([1, 2, 3, 4, 100])).toBe(true);
    expect(valid([10, 30, 50, 75])).toBe(false);
    expect(valid([10, 30, 50, 75, 100, 100])).toBe(false);
    expect(valid([10, 30, 30, 75, 100])).toBe(false);
    expect(valid([30, 10, 50, 75, 100])).toBe(false);
    expect(valid([0, 30, 50, 75, 100])).toBe(false);
    expect(valid([10, 30, 50, 75, 101])).toBe(false);
    expect(valid([10, 30.5, 50, 75, 100])).toBe(false);
  });

  test('keeps ring on cameras only', () => {
    const cards = tidyCards(
      [
        { id: 'door', kind: 'camera', entity: 'camera.door', ring: false, x: 0, y: 1, w: 4, h: 3 },
        { id: 'clock', kind: 'clock', ring: true, x: 4, y: 1, w: 4, h: 2 },
      ],
      { idle: false },
    );

    expect(cards.map((card) => card.ring)).toEqual([false, undefined]);
  });

  test('a server card names its system, once a page; no other card keeps one', () => {
    const cards = tidyCards(
      [
        { id: 'atlas', kind: 'server', system: 'at1as', x: 0, y: 1, w: 5, h: 4 },
        { id: 'again', kind: 'server', system: 'at1as', x: 5, y: 1, w: 5, h: 4 },
        { id: 'none', kind: 'server', x: 10, y: 1, w: 5, h: 4 },
        { id: 'busy', kind: 'containers', system: 'at1as', x: 0, y: 5, w: 5, h: 4 },
      ],
      { idle: false },
    );

    expect(cards.map(({ id, system }) => [id, system])).toEqual([
      ['atlas', 'at1as'],
      ['busy', undefined],
    ]);
  });

  test('tidies each page, keeping card ids and entities unique across the tab', () => {
    const light = { id: 'l', kind: 'entity' as const, entity: 'light.a', x: 0, y: 1, w: 3, h: 2 };

    const tidy = tidyLayout(
      layout({
        tabs: [
          {
            id: 'home',
            title: 'Home',
            areaChips: true,
            pages: [
              { cards: [light, card('c', 4, 1, 2, 2)] },
              // The light again, and card c's id again, go; d keeps its spot.
              { cards: [{ ...light, id: 'l2' }, card('c', 8, 1, 2, 2), card('d', 0, 1, 2, 2)] },
            ],
          },
        ],
      }),
    );

    expect(tidy.tabs[0]?.pages.map((page) => page.cards.map((item) => item.id))).toEqual([
      ['l', 'c'],
      ['d'],
    ]);
  });

  test('a tab has 1 to 5 pages of at most 32 cards', () => {
    const tab = (pages: unknown) => ({ id: 'home', title: 'Home', areaChips: false, pages });

    const parses = (pages: unknown) =>
      z.safeParse(FrameLayoutSchema, { ...DEFAULT_FRAME_LAYOUT, tabs: [tab(pages)] }).success;

    expect(parses([{ cards: [] }])).toBe(true);
    expect(parses(Array.from({ length: 5 }, () => ({ cards: [] })))).toBe(true);
    expect(parses([])).toBe(false);
    expect(parses(Array.from({ length: 6 }, () => ({ cards: [] })))).toBe(false);
    expect(
      parses([{ cards: Array.from({ length: 33 }, (_, i) => card(`c${i}`, 0, 1, 1, 1)) }]),
    ).toBe(false);
    // The old single grid is no longer a tab.
    expect(
      z.safeParse(FrameLayoutSchema, {
        ...DEFAULT_FRAME_LAYOUT,
        tabs: [{ id: 'home', title: 'Home', areaChips: false, cards: [] }],
      }).success,
    ).toBe(false);
  });

  for (const { name, cards, pages } of FRAME_PACK_CASES)
    test(`packCards: ${name}`, () => {
      expect(packCards(cards).map((page) => page.cards)).toEqual(pages);
    });

  for (const { name, cards, offset } of FRAME_CENTER_CASES)
    test(`centerOffset: ${name}`, () => {
      expect(centerOffset(cards, 1)).toEqual(offset);
    });

  test('centerOffset centers a room packed under its chip', () => {
    const [page] = packCards([card('a', 6, 3, 5, 2), card('b', 6, 5, 5, 2)]);
    const cards = page?.cards ?? [];
    const offset = centerOffset(cards, 1);
    const shifted = cards.map((item) => ({ x: item.x + offset.x, y: item.y + offset.y }));

    // Packed into 10 by 2 from the top left, they sit 3 columns in and 3.5 rows down.
    expect(offset).toEqual({ x: 3, y: 3.5 });
    expect(shifted).toEqual([
      { x: 3, y: 4.5 },
      { x: 8, y: 4.5 },
    ]);
  });
});
