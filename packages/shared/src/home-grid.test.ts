import { describe, expect, test } from 'bun:test';

import type { StoredHomeCard } from './home-cards';
import {
  findSpot,
  homeCardPresets,
  inReadingOrder,
  moveInReadingOrder,
  overlappingHomeCards,
  phoneHeight,
  phoneOrder,
  type PlacedHomeCard,
  placeHomeCards,
} from './home-grid';

const boxes = (cards: readonly PlacedHomeCard[]) =>
  cards.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));

const ids = (cards: readonly { id: string }[]) => cards.map((card) => card.id);

describe('placing', () => {
  test('a list saved before the grid flows as Home showed it, at its medium heights', () => {
    const cards: StoredHomeCard[] = [
      { id: 'clock', kind: 'clock', width: 3 },
      { id: 'needs', kind: 'needs' },
      { id: 'today', kind: 'today', width: 2 },
      { id: 'weather', kind: 'weather' },
      { id: 'todos', kind: 'todos', width: 2 },
    ];

    const placed = placeHomeCards(cards);

    expect(boxes(placed)).toEqual([
      { id: 'clock', x: 0, y: 0, w: 12, h: 3 },
      { id: 'needs', x: 0, y: 3, w: 4, h: 6 },
      { id: 'today', x: 4, y: 3, w: 8, h: 6 },
      { id: 'weather', x: 0, y: 9, w: 4, h: 3 },
      { id: 'todos', x: 4, y: 9, w: 8, h: 6 },
    ]);
    expect(ids(inReadingOrder(placed))).toEqual(ids(cards));
    expect(overlappingHomeCards(placed).size).toBe(0);
  });

  test('a card with a box keeps it inside the grid; one with part of a box is packed around it', () => {
    const placed = placeHomeCards([
      { id: 'clock', kind: 'clock', x: 10, y: 2, w: 5, h: 3 },
      { id: 'needs', kind: 'needs', x: 0, y: 0, w: 4 },
      { id: 'todos', kind: 'todos', width: 2 },
    ]);

    expect(boxes(placed)).toEqual([
      { id: 'clock', x: 7, y: 2, w: 5, h: 3 },
      { id: 'needs', x: 0, y: 0, w: 4, h: 6 },
      { id: 'todos', x: 4, y: 5, w: 8, h: 6 },
    ]);
    expect(overlappingHomeCards(placed).size).toBe(0);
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

    expect(overlappingHomeCards(placed)).toEqual(new Set(['a', 'b']));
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

    const stacked = phoneOrder(cards);

    expect(ids(stacked)).toEqual(['clock', 'todos', 'weather']);
    expect(stacked.map(phoneHeight)).toEqual([2, 6, 3]);
  });
});

describe('moving in reading order', () => {
  // A hand-arranged layout: a gap at the top right, and a card pushed to the far right.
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
    expect(overlappingHomeCards(moved).size).toBe(0);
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
