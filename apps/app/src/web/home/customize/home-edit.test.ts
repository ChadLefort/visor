import { expect, test } from 'bun:test';

import { DEFAULT_HOME_CARDS, HOME_CARDS_MAX, type HomeCard } from '@visor/shared/home-cards';
import { homeCardPresets, overlappingHomeCards } from '@visor/shared/home-grid';

import {
  addCard,
  nextSystem,
  type PlacedCard,
  placedCards,
  presetOf,
  removeCard,
  reorderCard,
  restoreCard,
  showCard,
  showSystem,
  sizeCard,
  withBox,
} from './home-edit';

const boxes = (cards: readonly PlacedCard[]) =>
  cards.map(({ id, x, y, w, h }) => `${id} ${x},${y} ${w}x${h}`);

// Read row by row, then left to right.
const readsInOrder = (cards: readonly PlacedCard[]) =>
  cards.every((card, index) => {
    const before = cards[index - 1];

    return !before || card.y > before.y || (card.y === before.y && card.x > before.x);
  });

// Three cards side by side, each four wide and six tall.
const ROW: HomeCard[] = [
  { id: 'needs', kind: 'needs', x: 0, y: 0, w: 4, h: 6 },
  { id: 'today', kind: 'today', x: 4, y: 0, w: 4, h: 6 },
  { id: 'todos', kind: 'todos', x: 8, y: 0, w: 4, h: 6 },
];

const placed = (id: string) => {
  const card = placedCards(ROW).find((item) => item.id === id);

  if (!card) throw new Error(`No ${id} card.`);

  return card;
};

test("the first edit of a layout saved without boxes writes every card's box", () => {
  const saved: HomeCard[] = [...DEFAULT_HOME_CARDS, { id: 'clock', kind: 'clock', width: 3 }];

  expect(boxes(sizeCard(saved, 'today', 'small'))).toEqual([
    'needs 0,0 4x6',
    'today 4,0 4x3',
    'todos 8,0 4x6',
    'clock 0,6 12x3',
  ]);
});

test('a card moved onto others keeps its place and pushes them straight down, in reading order', () => {
  const next = withBox(ROW, { ...placed('needs'), x: 3, y: 2 });

  expect(boxes(next)).toEqual(['todos 8,0 4x6', 'needs 3,2 4x6', 'today 4,8 4x6']);
  expect(overlappingHomeCards(next).size).toBe(0);
  expect(readsInOrder(next)).toBe(true);
});

test('a box past the grid is brought back inside it in whole cells', () => {
  const next = withBox(ROW, { ...placed('needs'), x: 10.6, y: -3, w: 4.2, h: 40 });

  expect(next.find((card) => card.id === 'needs')).toMatchObject({ x: 8, y: 0, w: 4, h: 12 });
  expect(overlappingHomeCards(next).size).toBe(0);
});

test('a preset sizes the card from its top left, and any other size is its own', () => {
  const next = sizeCard(ROW, 'needs', 'large');
  const needs = next.find((card) => card.id === 'needs');

  expect(needs).toMatchObject({ x: 0, y: 0, ...homeCardPresets({ kind: 'needs' }).large });
  expect(needs && presetOf(needs)).toBe('large');
  expect(overlappingHomeCards(next).size).toBe(0);
  expect(presetOf(placed('needs'))).toBeUndefined();
});

test('a weather card at a preset takes that preset of what it shows now; its own size stays', () => {
  const weather: HomeCard[] = [{ id: 'weather', kind: 'weather', x: 0, y: 0, w: 4, h: 3 }];

  expect(showCard(weather, 'weather', 'hourly')[0]).toMatchObject({
    shows: 'hourly',
    ...homeCardPresets({ kind: 'weather', shows: 'hourly' }).medium,
  });

  const own: HomeCard[] = [{ id: 'weather', kind: 'weather', x: 0, y: 0, w: 7, h: 2 }];

  expect(showCard(own, 'weather', 'daily')[0]).toMatchObject({ shows: 'daily', w: 7, h: 2 });
});

test('a server card shows a system, or the first Beszel lists once it is unset', () => {
  const server: HomeCard[] = [{ id: 'server', kind: 'server', x: 0, y: 0, w: 5, h: 4 }];
  const chosen = showSystem(server, 'server', 'pbody1');

  expect(chosen[0]?.system).toBe('pbody1');
  expect(showSystem(chosen, 'server', undefined)[0]).not.toHaveProperty('system');
});

test('a new card goes in the first free spot at its medium size, with an id of its own', () => {
  const added = addCard(ROW, { kind: 'needs' });

  expect(added?.card).toMatchObject({ id: 'needs-2', x: 0, y: 6, w: 5, h: 6 });
  expect(added && overlappingHomeCards(added.cards).size).toBe(0);
});

test('a card dropped on a cell takes it, and the cards there move down', () => {
  const dropped = addCard(ROW, { kind: 'clock' }, { x: 2, y: 1 });

  expect(dropped && boxes(dropped.cards)).toEqual([
    'todos 8,0 4x6',
    'clock 2,1 5x3',
    'needs 0,4 4x6',
    'today 4,4 4x6',
  ]);
});

test('Home takes no card past the most it holds', () => {
  const full = Array.from({ length: HOME_CARDS_MAX }, (_, index) => ({
    id: `clock-${index}`,
    kind: 'clock' as const,
  }));

  expect(addCard(full, { kind: 'clock' })).toBeUndefined();
});

test('removing a card leaves the others where they are', () => {
  expect(boxes(removeCard(ROW, 'today'))).toEqual(['needs 0,0 4x6', 'todos 8,0 4x6']);
});

test('a card turned back on takes its old box when free, else the next free spot', () => {
  const without = removeCard(ROW, 'today');

  expect(boxes(restoreCard(without, placed('today')) ?? [])).toEqual(boxes(placedCards(ROW)));

  const taken = addCard(without, { kind: 'clock' }, { x: 4, y: 0 })?.cards ?? [];

  expect(restoreCard(taken, placed('today'))?.find((card) => card.id === 'today')).toMatchObject({
    x: 4,
    y: 3,
  });
});

test('a phone reorder moves the card in reading order and the grid follows, without overlaps', () => {
  const next = reorderCard(ROW, 'todos', 0);

  expect(next.map((card) => card.id)).toEqual(['todos', 'needs', 'today']);
  expect(overlappingHomeCards(next).size).toBe(0);
  expect(readsInOrder(next)).toBe(true);
});

test('a second server card starts on a system no server card shows yet', () => {
  const systems = [{ id: 'atlas1' }, { id: 'pbody1' }];

  expect(nextSystem(ROW, systems)).toBeUndefined();
  expect(nextSystem([{ id: 'server', kind: 'server' }], systems)).toBe('pbody1');
  expect(
    nextSystem(
      [
        { id: 'server', kind: 'server', system: 'pbody1' },
        { id: 'server-2', kind: 'server', system: 'atlas1' },
      ],
      systems,
    ),
  ).toBeUndefined();
});
