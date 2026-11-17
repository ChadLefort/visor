import { expect, it } from 'bun:test';

import { DEFAULT_HOME_CARDS, type HomeCard } from '@visor/shared/home-cards';

import { dropSpot, moveCard, placeCard, resizeCard, widenCard } from './home-edit';

const ids = (cards: readonly HomeCard[]) => cards.map((card) => card.id);

it('adds a card at the end, or beside the card it was dropped on', () => {
  expect(ids(placeCard(DEFAULT_HOME_CARDS, 'clock'))).toEqual(['needs', 'today', 'todos', 'clock']);
  expect(placeCard(DEFAULT_HOME_CARDS, 'clock').at(-1)).toEqual({ id: 'clock', kind: 'clock' });
  expect(ids(placeCard(DEFAULT_HOME_CARDS, 'clock', { id: 'today', side: 'before' }))).toEqual([
    'needs',
    'clock',
    'today',
    'todos',
  ]);
  expect(ids(placeCard(DEFAULT_HOME_CARDS, 'clock', { id: 'gone', side: 'after' }))).toEqual([
    'needs',
    'today',
    'todos',
    'clock',
  ]);
});

it('moves a card Home already has rather than adding it twice', () => {
  const cards = widenCard(DEFAULT_HOME_CARDS, 'todos', 2);

  expect(placeCard(cards, 'todos', { id: 'needs', side: 'before' })).toEqual([
    { id: 'todos', kind: 'todos', width: 2 },
    { id: 'needs', kind: 'needs' },
    { id: 'today', kind: 'today' },
  ]);
  expect(ids(placeCard(cards, 'needs', { id: 'todos', side: 'after' }))).toEqual([
    'today',
    'todos',
    'needs',
  ]);
  expect(placeCard(cards, 'todos', { id: 'todos', side: 'before' })).toEqual(cards);
});

it('moves a card a place at a time, staying put at either end', () => {
  expect(ids(moveCard(DEFAULT_HOME_CARDS, 'today', 1))).toEqual(['needs', 'todos', 'today']);
  expect(ids(moveCard(DEFAULT_HOME_CARDS, 'today', -1))).toEqual(['today', 'needs', 'todos']);
  expect(ids(moveCard(DEFAULT_HOME_CARDS, 'needs', -1))).toEqual(['needs', 'today', 'todos']);
  expect(ids(moveCard(DEFAULT_HOME_CARDS, 'todos', 1))).toEqual(['needs', 'today', 'todos']);
});

it('widens a card from one column to all three, keeping one column unsaved', () => {
  const twice = resizeCard(resizeCard(DEFAULT_HOME_CARDS, 'today', 1), 'today', 1);

  expect(twice[1]).toEqual({ id: 'today', kind: 'today', width: 3 });
  expect(resizeCard(twice, 'today', 1)[1]).toEqual({ id: 'today', kind: 'today', width: 3 });
  expect(resizeCard(DEFAULT_HOME_CARDS, 'today', -1)[1]).toEqual({ id: 'today', kind: 'today' });
  expect(widenCard(twice, 'today', 1)[1]).toEqual({ id: 'today', kind: 'today' });
});

it('drops beside the nearest card on the nearest row, by which half the pointer is over', () => {
  const boxes = [
    { id: 'needs', left: 0, top: 0, right: 100, bottom: 100 },
    { id: 'today', left: 116, top: 0, right: 316, bottom: 100 },
    { id: 'todos', left: 0, top: 116, right: 100, bottom: 216 },
  ];

  expect(dropSpot(boxes, { x: 20, y: 50 }, 316)).toEqual({ id: 'needs', side: 'before' });
  expect(dropSpot(boxes, { x: 108, y: 50 }, 316)).toEqual({ id: 'needs', side: 'after' });
  expect(dropSpot(boxes, { x: 300, y: 50 }, 316)).toEqual({ id: 'today', side: 'after' });
  // In the gap between rows, and past the last card of a short row.
  expect(dropSpot(boxes, { x: 20, y: 110 }, 316)).toEqual({ id: 'todos', side: 'before' });
  expect(dropSpot(boxes, { x: 250, y: 150 }, 316)).toEqual({ id: 'todos', side: 'after' });
  expect(dropSpot(boxes, { x: 30, y: 300 }, 316)).toEqual({ id: 'todos', side: 'before' });
  expect(dropSpot([], { x: 50, y: 50 }, 316)).toBeUndefined();
});

it('drops above or below a card as wide as the grid, as stacked cards are', () => {
  const stacked = [
    { id: 'needs', left: 0, top: 0, right: 360, bottom: 100 },
    { id: 'today', left: 0, top: 116, right: 360, bottom: 216 },
  ];

  expect(dropSpot(stacked, { x: 340, y: 20 }, 360)).toEqual({
    id: 'needs',
    side: 'before',
    across: true,
  });
  expect(dropSpot(stacked, { x: 20, y: 90 }, 360)).toEqual({
    id: 'needs',
    side: 'after',
    across: true,
  });
  expect(dropSpot(stacked, { x: 20, y: 110 }, 360)).toEqual({
    id: 'today',
    side: 'before',
    across: true,
  });
});
