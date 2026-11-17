import { expect, test } from 'bun:test';

import {
  DEFAULT_HOME_CARDS,
  HOME_CARD_KINDS,
  HOME_CARDS_MAX,
  HOME_GRID,
  HOME_WEATHER_SHOWS,
  type HomeCard,
} from '@visor/shared/home-cards';
import { findSpot, homeCardPresets, overlappingHomeCards } from '@visor/shared/home-grid';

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

// A seeded random number from 0 up to 1, so a failing layout comes back the same every run.
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;

  let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);

  value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;

  return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
};

const KINDS = HOME_CARD_KINDS;

// A valid saved layout: up to 24 cards that don't overlap, each with its own fields kept, some
// with a box and some packed, as Home saved them before the grid.
const layout = (random: () => number): PlacedCard[] => {
  const cards: HomeCard[] = [];
  const count = Math.floor(random() * (HOME_CARDS_MAX + 1));

  for (let index = 0; index < count; index++) {
    const kind = KINDS[Math.floor(random() * KINDS.length)] ?? 'clock';

    const card: HomeCard = {
      id: `card-${index}`,
      kind,
      note: `kept ${index}`,
      ...(kind === 'server' ? { system: `system${index}` } : {}),
      ...(kind === 'weather' ? { shows: HOME_WEATHER_SHOWS[index % 3] ?? 'now' } : {}),
    };

    if (random() < 0.3) {
      cards.push(card);
      continue;
    }

    const size = { w: 1 + Math.floor(random() * 12), h: 1 + Math.floor(random() * 12) };
    const spot = findSpot(placedCards(cards), size);

    cards.push({ ...card, ...spot, ...size });
  }

  return placedCards(cards);
};

// Every rule a saved layout keeps.
const expectValid = (next: readonly PlacedCard[], from: readonly HomeCard[]) => {
  expect(next.length).toBeLessThanOrEqual(HOME_CARDS_MAX);
  expect(new Set(next.map((card) => card.id)).size).toBe(next.length);
  expect(overlappingHomeCards(next).size).toBe(0);
  expect(readsInOrder(next)).toBe(true);

  for (const card of next) {
    expect([card.x, card.y, card.w, card.h].every(Number.isInteger)).toBe(true);
    expect(card.x + card.w).toBeLessThanOrEqual(HOME_GRID.columns);
    expect(card.y + card.h).toBeLessThanOrEqual(HOME_GRID.rows);
    expect(Math.min(card.x, card.y, card.w - 1, card.h - 1)).toBeGreaterThanOrEqual(0);

    const was = from.find((item) => item.id === card.id);

    // The fields an edit doesn't touch: one a newer build added, a server's and a weather card's.
    for (const field of ['note', 'system', 'shows'] as const)
      if (was?.[field] !== undefined) expect(card[field]).toBe(was[field]);
  }
};

test('every edit of many generated layouts keeps a valid layout', () => {
  const random = seeded(20_261_117);

  for (let run = 0; run < 300; run++) {
    const cards = layout(random);
    const pick = cards[Math.floor(random() * cards.length)];
    const cell = { x: Math.floor(random() * 14) - 1, y: Math.floor(random() * 30) - 1 };
    const kind = KINDS[Math.floor(random() * KINDS.length)] ?? 'clock';

    expectValid(cards, cards);
    expectValid(addCard(cards, { kind })?.cards ?? cards, cards);
    expectValid(addCard(cards, { kind }, cell)?.cards ?? cards, cards);

    if (!pick) continue;

    const box = { ...cell, w: 1 + Math.floor(random() * 14), h: Math.floor(random() * 14) };

    expectValid(withBox(cards, { ...pick, ...box }), cards);
    expectValid(reorderCard(cards, pick.id, Math.floor(random() * cards.length)), cards);
    expectValid(restoreCard(removeCard(cards, pick.id), pick) ?? cards, cards);
  }
});
