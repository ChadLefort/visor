import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { homeCardsOf, HomeCardsSchema, homeUsageCornerOf, storedHomeCards } from './home-cards';
import type { StoredHomeCard } from './home-cards';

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

test('Home shows a server and the busiest containers beside its other cards', () => {
  const list: StoredHomeCard[] = [
    { id: 'containers', kind: 'containers', x: 0, y: 0, w: 5, h: 4 },
    { id: 'atlas', kind: 'server', system: 'atlas1' },
    { id: 'todos', kind: 'todos' },
  ];

  expect(homeCardsOf(list)).toEqual(list);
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

test("Home's usage ring keeps a corner it knows and is top right otherwise", () => {
  expect(homeUsageCornerOf('top-left')).toBe('top-left');
  expect(homeUsageCornerOf('off')).toBe('off');
  expect(homeUsageCornerOf(undefined)).toBe('top-right');
  expect(homeUsageCornerOf('bottom-left')).toBe('top-right');
});
