import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { homeCardsOf, HomeCardsSchema, type StoredHomeCard, storedHomeCards } from './home-cards';

test('a card keeps a field a newer build adds', () => {
  const card = { id: 'clock', kind: 'clock' as const, x: 0, y: 0, w: 4, h: 3, title: 'Desk' };

  expect(storedHomeCards([card])).toEqual([card]);
  expect(homeCardsOf([card])).toEqual([card]);
});

test('a server per system and weather per what it shows, each once', () => {
  const cards = storedHomeCards([
    { id: 'atlas', kind: 'server', system: 'atlas1' },
    { id: 'pbody', kind: 'server', system: 'pbody1' },
    { id: 'atlas-2', kind: 'server', system: 'atlas1' },
    { id: 'now', kind: 'weather' },
    { id: 'hours', kind: 'weather', shows: 'hourly' },
    { id: 'now-2', kind: 'weather', shows: 'now' },
    { id: 'clock', kind: 'clock' },
    { id: 'clock-2', kind: 'clock' },
  ]);

  expect(cards.map((card) => card.id)).toEqual(['atlas', 'pbody', 'now', 'hours', 'clock']);
  expect(z.safeParse(HomeCardsSchema, cards).success).toBe(true);

  expect(
    z.safeParse(HomeCardsSchema, [
      { id: 'a', kind: 'weather' },
      { id: 'b', kind: 'weather', shows: 'now' },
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
