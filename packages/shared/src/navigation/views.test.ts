import { expect, test } from 'bun:test';

import fixtures from './rail.fixtures.json';
import {
  DEFAULT_RAIL,
  DIVIDER,
  offActions,
  paletteViews,
  PLACES,
  railGroups,
  railOrder,
  sidebarLayout,
  VIEWS,
  viewShown,
} from './views';
import type { Place, View } from './views';

const ids = (groups: Place[][]): string[][] => groups.map((group) => group.map(({ id }) => id));

test('the default rail places every view', () => {
  expect(railOrder()).toEqual([...DEFAULT_RAIL]);
});

test('the web leaves out the places only the iPhone app has', () => {
  const web = new Set<string>(VIEWS.map(({ id }) => id));

  expect(PLACES.filter(({ id }) => !web.has(id)).every(({ phone }) => phone)).toBe(true);
  expect(railOrder()).not.toContain('terminal');
});

test('the palette goes to every offered view but Chat, which New chat opens', () => {
  const shown = (view: View) => viewShown(view, { off: ['todos'], gh: false, jira: true });

  expect(paletteViews(shown).map(({ id }) => id)).toEqual([
    'work',
    'calendar',
    'code',
    'jira',
    'bot',
    'servers',
    'usage',
  ]);
});

test('a Go key leaves only with its view turned off', () => {
  expect([...offActions([])]).toEqual([]);
  expect([...offActions(['calendar'])]).toEqual(['mac.go-calendar']);
});

test('the dashboard’s layout drops what this build doesn’t know rather than failing', () => {
  expect(sidebarLayout({ order: ['chat', 'gone', DIVIDER], off: ['todos', 'gone'] })).toEqual({
    order: ['chat', DIVIDER],
    off: ['todos'],
  });
  expect(sidebarLayout(undefined)).toEqual({ order: undefined, off: [] });
});

test.each(fixtures)('$name', ({ order, off, gh, jira, groups, phone }) => {
  const layout = sidebarLayout({ order, off });
  const shown = (place: Place) => viewShown(place, { off: layout.off, gh, jira });

  expect(ids(railGroups(layout.order, shown, VIEWS))).toEqual(groups);
  expect(ids(railGroups(layout.order, shown, PLACES))).toEqual(phone);
});
