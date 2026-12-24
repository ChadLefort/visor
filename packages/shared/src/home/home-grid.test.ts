import { describe, expect, test } from 'bun:test';

import { overlapping } from '../grid/grid';
import { HOME_CARD_VIEWS, HOME_GRID } from './home-cards';
import type { StoredHomeCard } from './home-cards';
import {
  clampHomeBox,
  findSpot,
  homeCardPresets,
  inReadingOrder,
  moveInReadingOrder,
  phoneHeight,
  placeHomeCards,
  shownHomeCards,
} from './home-grid';
import type { PlacedHomeCard } from './home-grid';
import fixtures from './home-grid.fixtures.json';

const boxes = (cards: readonly PlacedHomeCard[]) =>
  cards.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));

const ids = (cards: readonly { id: string }[]) => cards.map((card) => card.id);

describe('placing', () => {
  test('cards without boxes flow in rows of three, at their medium heights', () => {
    const cards: StoredHomeCard[] = [
      { id: 'clock', kind: 'clock' },
      { id: 'needs', kind: 'needs' },
      { id: 'today', kind: 'today' },
      { id: 'weather', kind: 'weather' },
      { id: 'todos', kind: 'todos' },
    ];

    const placed = placeHomeCards(cards);

    expect(boxes(placed)).toEqual([
      { id: 'clock', x: 0, y: 0, w: 4, h: 3 },
      { id: 'needs', x: 4, y: 0, w: 4, h: 6 },
      { id: 'today', x: 8, y: 0, w: 4, h: 6 },
      { id: 'weather', x: 0, y: 6, w: 4, h: 3 },
      { id: 'todos', x: 4, y: 6, w: 4, h: 6 },
    ]);
    expect(ids(inReadingOrder(placed))).toEqual(ids(cards));
    expect(overlapping(placed).size).toBe(0);
  });

  test('a card with a box keeps it inside the grid; one with part of a box is packed around it', () => {
    const placed = placeHomeCards([
      { id: 'clock', kind: 'clock', x: 10, y: 2, w: 5, h: 3 },
      { id: 'needs', kind: 'needs', x: 0, y: 0, w: 4 },
      { id: 'todos', kind: 'todos' },
    ]);

    expect(boxes(placed)).toEqual([
      { id: 'clock', x: 7, y: 2, w: 5, h: 3 },
      { id: 'needs', x: 0, y: 0, w: 4, h: 6 },
      { id: 'todos', x: 4, y: 5, w: 4, h: 6 },
    ]);
    expect(overlapping(placed).size).toBe(0);
  });

  test('two servers sit side by side, each its own card', () => {
    const placed = placeHomeCards([
      { id: 'atlas', kind: 'server', system: 'atlas1' },
      { id: 'pbody', kind: 'server', system: 'pbody1' },
    ]);

    expect(placed.map(({ id, system, x, y }) => ({ id, system, x, y }))).toEqual([
      { id: 'atlas', system: 'atlas1', x: 0, y: 0 },
      { id: 'pbody', system: 'pbody1', x: 4, y: 0 },
    ]);
  });

  test('cards that share cells are marked, and nothing else', () => {
    const placed = placeHomeCards([
      { id: 'a', kind: 'clock', x: 0, y: 0, w: 4, h: 3 },
      { id: 'b', kind: 'needs', x: 3, y: 2, w: 4, h: 3 },
      { id: 'c', kind: 'todos', x: 8, y: 0, w: 4, h: 3 },
    ]);

    expect(overlapping(placed)).toEqual(new Set(['a', 'b']));
  });

  test('a new card goes in the first free spot, or under them all', () => {
    const taken = [
      { x: 0, y: 0, w: 8, h: 3 },
      { x: 8, y: 0, w: 4, h: 2 },
    ];

    expect(findSpot(taken, { w: 4, h: 2 })).toEqual({ x: 8, y: 2 });
    expect(findSpot(taken, { w: 12, h: 2 })).toEqual({ x: 0, y: 3 });
    expect(findSpot([], { w: 20, h: 1 })).toEqual({ x: 0, y: 0 });
  });
});

describe('the grid’s edges', () => {
  test('a box from a drag’s arithmetic comes back in whole cells inside the grid', () => {
    expect(clampHomeBox({ x: 2.6, y: 3.4, w: 4.5, h: 2.2 })).toEqual({ x: 3, y: 3, w: 5, h: 2 });
    expect(clampHomeBox({ x: 10.7, y: -2, w: 3, h: 40 })).toEqual({ x: 9, y: 0, w: 3, h: 12 });
    expect(clampHomeBox({ x: Number.NaN, y: Infinity, w: Number.NaN, h: -Infinity })).toEqual({
      x: 0,
      y: 0,
      w: 1,
      h: 1,
    });
    expect(clampHomeBox({ x: 0, y: 5000, w: 12, h: 6 })).toEqual({
      x: 0,
      y: HOME_GRID.rows - 6,
      w: 12,
      h: 6,
    });
  });

  test('a box that isn’t numbers is packed instead', () => {
    expect(
      boxes(placeHomeCards([{ id: 'clock', kind: 'clock', x: Number.NaN, y: 0, w: 4, h: 3 }])),
    ).toEqual([{ id: 'clock', x: 0, y: 0, w: 4, h: 3 }]);
  });

  test('a spot always lies inside the grid, even with the cards at its foot', () => {
    const foot = [{ x: 0, y: HOME_GRID.rows - 12, w: 12, h: 12 }];

    expect(findSpot(foot, { w: 4, h: 6 }, { x: 0, y: HOME_GRID.rows - 12 })).toEqual({
      x: 0,
      y: 0,
    });

    const full = [{ x: 0, y: 0, w: 12, h: HOME_GRID.rows }];
    const spot = findSpot(full, { w: 4, h: 6 });

    expect(spot.y + 6).toBeLessThanOrEqual(HOME_GRID.rows);
  });
});

describe('sizes', () => {
  test('each kind snaps to the frame’s sizes, the wide forecasts to Home’s 12 columns', () => {
    expect(homeCardPresets({ kind: 'todos' })).toEqual({
      small: { w: 4, h: 3 },
      medium: { w: 5, h: 6 },
      large: { w: 6, h: 9 },
    });
    expect(homeCardPresets({ kind: 'weather' }).medium).toEqual({ w: 4, h: 3 });
    expect(homeCardPresets({ kind: 'weather', shows: 'hourly' }).large).toEqual({ w: 12, h: 5 });
    expect(homeCardPresets({ kind: 'server' }).medium).toEqual({ w: 5, h: 4 });
  });

  test('a phone stacks cards in reading order, each at most its medium height', () => {
    const cards: StoredHomeCard[] = [
      { id: 'todos', kind: 'todos', x: 4, y: 0, w: 6, h: 9 },
      { id: 'clock', kind: 'clock', x: 0, y: 0, w: 4, h: 2 },
      { id: 'weather', kind: 'weather', x: 0, y: 2, w: 4, h: 6 },
    ];

    const stacked = inReadingOrder(placeHomeCards(cards));

    expect(ids(stacked)).toEqual(['clock', 'todos', 'weather']);
    expect(stacked.map(phoneHeight)).toEqual([2, 6, 3]);
  });
});

describe('moving in reading order', () => {
  const layout: StoredHomeCard[] = [
    { id: 'clock', kind: 'clock', x: 0, y: 0, w: 4, h: 3 },
    { id: 'weather', kind: 'weather', x: 4, y: 0, w: 4, h: 3 },
    { id: 'needs', kind: 'needs', x: 0, y: 3, w: 5, h: 6 },
    { id: 'today', kind: 'today', x: 7, y: 3, w: 5, h: 6 },
    { id: 'todos', kind: 'todos', x: 0, y: 9, w: 12, h: 4 },
  ];

  const invariants = (moved: PlacedHomeCard[], order: string[]) => {
    expect(ids(moved)).toEqual(order);
    expect(ids(inReadingOrder(moved))).toEqual(order);
    expect(overlapping(moved).size).toBe(0);
    expect(ids(moved).toSorted()).toEqual(ids(layout).toSorted());

    for (const card of moved) {
      const before = layout.find((other) => other.id === card.id);

      expect({ w: card.w, h: card.h }).toEqual({ w: before?.w ?? 0, h: before?.h ?? 0 });
    }
  };

  test('moving a card up keeps the cards before it and repacks from there', () => {
    const moved = moveInReadingOrder(layout, 'today', 1);

    invariants(moved, ['clock', 'today', 'weather', 'needs', 'todos']);
    expect(boxes(moved).slice(0, 1)).toEqual([{ id: 'clock', x: 0, y: 0, w: 4, h: 3 }]);
    expect(boxes(moved)).toEqual([
      { id: 'clock', x: 0, y: 0, w: 4, h: 3 },
      { id: 'today', x: 4, y: 0, w: 5, h: 6 },
      { id: 'weather', x: 0, y: 3, w: 4, h: 3 },
      { id: 'needs', x: 0, y: 6, w: 5, h: 6 },
      { id: 'todos', x: 0, y: 12, w: 12, h: 4 },
    ]);
  });

  test('moving a card down leaves the cards it passes where they were', () => {
    const moved = moveInReadingOrder(layout, 'clock', 2);

    invariants(moved, ['weather', 'needs', 'clock', 'today', 'todos']);
    expect(boxes(moved)).toEqual([
      { id: 'weather', x: 4, y: 0, w: 4, h: 3 },
      { id: 'needs', x: 0, y: 3, w: 5, h: 6 },
      { id: 'clock', x: 5, y: 3, w: 4, h: 3 },
      { id: 'today', x: 5, y: 6, w: 5, h: 6 },
      { id: 'todos', x: 0, y: 12, w: 12, h: 4 },
    ]);
  });

  test('to the last place, past the end, or nowhere', () => {
    invariants(moveInReadingOrder(layout, 'clock', 99), [
      'weather',
      'needs',
      'today',
      'todos',
      'clock',
    ]);
    expect(boxes(moveInReadingOrder(layout, 'needs', 2))).toEqual(boxes(placeHomeCards(layout)));
    expect(boxes(moveInReadingOrder(layout, 'radar', 0))).toEqual(boxes(placeHomeCards(layout)));
  });

  test('cards that overlapped before the move point are mended', () => {
    const overlapped: StoredHomeCard[] = [
      { id: 'clock', kind: 'clock', x: 0, y: 0, w: 6, h: 3 },
      { id: 'weather', kind: 'weather', x: 2, y: 1, w: 4, h: 3 },
      { id: 'todos', kind: 'todos', x: 0, y: 6, w: 4, h: 3 },
    ];

    const moved = moveInReadingOrder(overlapped, 'todos', 2);

    expect(overlapping(moved).size).toBe(0);
    expect(boxes(moved)).toEqual([
      { id: 'clock', x: 0, y: 0, w: 6, h: 3 },
      { id: 'weather', x: 6, y: 0, w: 4, h: 3 },
      { id: 'todos', x: 0, y: 6, w: 4, h: 3 },
    ]);
  });

  test('every card to every place keeps every invariant', () => {
    const mixed: StoredHomeCard[] = [
      { id: 'clock', kind: 'clock', x: 0, y: 0, w: 5, h: 3 },
      { id: 'weather', kind: 'weather', x: 3, y: 1, w: 4, h: 3 },
      { id: 'needs', kind: 'needs' },
      { id: 'atlas', kind: 'server', system: 'atlas1', x: 8, y: 0, w: 4, h: 4 },
      { id: 'pbody', kind: 'server', system: 'pbody1', x: 2 },
      { id: 'busy', kind: 'containers' },
      { id: 'todos', kind: 'todos', x: 0, y: 30, w: 12, h: 4 },
    ];

    const placed = placeHomeCards(mixed);
    const order = ids(inReadingOrder(placed));

    for (const card of mixed) {
      for (let toIndex = -1; toIndex <= mixed.length; toIndex++) {
        const moved = moveInReadingOrder(mixed, card.id, toIndex);
        const from = order.indexOf(card.id);
        const to = Math.min(Math.max(toIndex, 0), order.length - 1);
        const expected = order.toSpliced(from, 1).toSpliced(to, 0, card.id);

        expect(ids(moved)).toEqual(expected);
        expect(ids(inReadingOrder(moved))).toEqual(expected);
        expect(overlapping(moved).size).toBe(0);
        expect(new Set(ids(moved)).size).toBe(mixed.length);
        expect(moveInReadingOrder(mixed, card.id, toIndex)).toEqual(moved);

        for (const box of moved) {
          const before = placed.find((other) => other.id === box.id);

          expect([box.w, box.h]).toEqual([before?.w ?? 0, before?.h ?? 0]);
          expect([box.x, box.y].every(Number.isInteger)).toBe(true);
          expect(box.x + box.w).toBeLessThanOrEqual(HOME_GRID.columns);
          expect(box.y + box.h).toBeLessThanOrEqual(HOME_GRID.rows);
        }
      }
    }
  });

  test('a list saved before the grid gets boxes in its new order', () => {
    const moved = moveInReadingOrder(
      [
        { id: 'needs', kind: 'needs' },
        { id: 'today', kind: 'today' },
        { id: 'todos', kind: 'todos' },
      ],
      'todos',
      0,
    );

    expect(boxes(moved)).toEqual([
      { id: 'todos', x: 0, y: 0, w: 4, h: 6 },
      { id: 'needs', x: 4, y: 0, w: 4, h: 6 },
      { id: 'today', x: 8, y: 0, w: 4, h: 6 },
    ]);
  });
});

// The iPhone app lays out the same cards from this file, so its copy of the grid can't drift.
describe('the layouts the phone shares', () => {
  const stored = (cards: readonly object[]) => cards as StoredHomeCard[];

  test('place the same here', () => {
    for (const { cards, placed } of fixtures.places) {
      expect(boxes(inReadingOrder(placeHomeCards(stored(cards))))).toEqual(placed);
    }
  });

  test('move the same here', () => {
    for (const { cards, id, to, placed } of fixtures.moves) {
      expect(boxes(moveInReadingOrder(stored(cards), id, to))).toEqual(placed);
    }
  });

  test('leave out the same cards here', () => {
    for (const { cards, off, placed } of fixtures.shown) {
      const [hidden, shown] = [true, false].map((gone) =>
        stored(cards).filter(
          ({ kind }) => (off as string[]).includes(HOME_CARD_VIEWS[kind] ?? '') === gone,
        ),
      );

      expect(boxes(inReadingOrder(shownHomeCards(shown ?? [], hidden ?? [])))).toEqual(placed);
    }
  });

  test('snap to the same sizes here', () => {
    for (const { kind, shows, sizes } of fixtures.presets) {
      expect(homeCardPresets({ kind, shows } as StoredHomeCard)).toEqual(sizes);
    }
  });
});
