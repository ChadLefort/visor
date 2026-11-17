import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import {
  type HomeCard,
  homeCardsOf,
  HomeCardsSchema,
  keepUnshownCards,
  type StoredHomeCard,
  storedHomeCards,
} from './home-cards';

test('a card keeps a field a newer build adds', () => {
  const card = { id: 'clock', kind: 'clock' as const, x: 0, y: 0, w: 4, h: 3, title: 'Desk' };

  expect(storedHomeCards([card])).toEqual([card]);
  expect(homeCardsOf([card])).toEqual([card]);
});

test('cards are told apart by id alone, so a second server or weather card saves at once', () => {
  const cards = storedHomeCards([
    { id: 'atlas', kind: 'server', system: 'atlas1' },
    { id: 'server-2', kind: 'server' },
    { id: 'server-3', kind: 'server' },
    { id: 'now', kind: 'weather' },
    { id: 'now-copy', kind: 'weather', shows: 'now' },
    { id: 'atlas', kind: 'clock' },
  ]);

  expect(cards.map((card) => card.id)).toEqual([
    'atlas',
    'server-2',
    'server-3',
    'now',
    'now-copy',
  ]);
  expect(z.safeParse(HomeCardsSchema, cards).success).toBe(true);
  expect(
    z.safeParse(HomeCardsSchema, [
      { id: 'a', kind: 'weather' },
      { id: 'a', kind: 'clock' },
    ]).success,
  ).toBe(false);
});

test('Home leaves out the kinds it doesn’t show yet; settings keep them', () => {
  const list: StoredHomeCard[] = [
    { id: 'containers', kind: 'containers', x: 0, y: 0, w: 5, h: 4 },
    { id: 'todos', kind: 'todos' },
  ];

  expect(storedHomeCards(list)).toEqual(list);
  expect(homeCardsOf(list)).toEqual([{ id: 'todos', kind: 'todos' }]);
});

test('a box off the grid or a card of no kind is dropped, not the list', () => {
  expect(
    storedHomeCards([
      { id: 'wide', kind: 'clock', x: 0, y: 0, w: 13, h: 3 },
      { id: 'radar', kind: 'radar' },
      { id: 'todos', kind: 'todos' },
    ]),
  ).toEqual([{ id: 'todos', kind: 'todos' }]);
});

test('an edit keeps the saved cards this build doesn’t show, where they were', () => {
  const saved: StoredHomeCard[] = [
    { id: 'atlas', kind: 'server', system: 'atlas1', x: 0, y: 0, w: 5, h: 4, title: 'Atlas' },
    { id: 'needs', kind: 'needs' },
    { id: 'busy', kind: 'containers' },
    { id: 'todos', kind: 'todos' },
  ];

  const shown = homeCardsOf(saved);

  expect(keepUnshownCards(shown, saved)).toEqual(saved);

  const edited: HomeCard[] = [
    { id: 'todos', kind: 'todos', width: 2 },
    { id: 'needs', kind: 'needs' },
  ];

  expect(keepUnshownCards(edited, saved)).toEqual([
    saved[0],
    { id: 'todos', kind: 'todos', width: 2 },
    saved[2],
    { id: 'needs', kind: 'needs' },
  ]);
  expect(keepUnshownCards([], saved)).toEqual([saved[0], saved[2]]);
});
