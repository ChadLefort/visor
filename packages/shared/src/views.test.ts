import { expect, test } from 'bun:test';

import { keyActions } from './keybindings';
import fixtures from './rail.fixtures.json';
import {
  DEFAULT_RAIL,
  DIVIDER,
  offActions,
  paletteViews,
  railGroups,
  railOrder,
  sidebarLayout,
  type View,
  viewOn,
  VIEWS,
  viewShown,
} from './views';

const ids = (groups: View[][]) => groups.map((group) => group.map(({ id }) => id));

test('the default rail places every view', () => {
  expect(railOrder()).toEqual([...DEFAULT_RAIL]);
});

test('the owner’s order puts views where they said, and adds ones it never listed at the end', () => {
  const order = railOrder(['usage', DIVIDER, 'chat', 'chat', 'conversation']);

  expect(order.slice(0, 4)).toEqual(['usage', DIVIDER, 'chat', 'conversation']);
  expect(order.filter((entry) => entry !== DIVIDER)).toHaveLength(VIEWS.length);
});

test('views turned off leave the rail, and dividers around nothing collapse', () => {
  const off = ['bot', 'usage', 'jira'] as const;
  const shown = (view: View) => viewShown(view, { off, gh: true, jira: true });

  expect(ids(railGroups([DIVIDER, 'chat', DIVIDER, DIVIDER, 'bot', DIVIDER], shown))).toEqual([
    ['chat'],
    ['projects', 'conversation', 'todos', 'calendar', 'code', 'github', 'servers'],
  ]);
});

test('Development and Chats stay on, and GitHub and Jira need what they read', () => {
  expect(viewOn('chat', ['chat'])).toBe(true);
  expect(viewOn('conversation', ['conversation'])).toBe(true);
  expect(viewOn('calendar', ['calendar'])).toBe(false);

  const github = VIEWS.find(({ id }) => id === 'github');
  const jira = VIEWS.find(({ id }) => id === 'jira');

  if (!github || !jira) throw new Error('missing views');

  expect(viewShown(github, { gh: false, jira: true })).toBe(false);
  expect(viewShown(jira, { gh: true, jira: false })).toBe(false);
  expect(viewShown(github, { gh: true, jira: false })).toBe(true);
});

test('the palette goes to every offered view but Chat, which New chat opens', () => {
  const shown = (view: View) => viewShown(view, { off: ['todos'], gh: false, jira: true });

  expect(paletteViews(shown).map(({ id }) => id)).toEqual([
    'projects',
    'conversation',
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

test('each view has its Go menu action', () => {
  const go = keyActions().filter((action) => action.startsWith('mac.go-'));

  expect(go).toEqual(VIEWS.map(({ action }) => action));
});

test('the dashboard’s layout drops what this build doesn’t know rather than failing', () => {
  expect(sidebarLayout({ order: ['chat', 'gone', DIVIDER], off: ['todos', 'gone'] })).toEqual({
    order: ['chat', DIVIDER],
    off: ['todos'],
  });
  expect(sidebarLayout(undefined)).toEqual({ order: undefined, off: [] });
});

// The iPhone app's slide-out groups the rail with the same cases, in RailTests.swift.
test.each(fixtures)('$name', ({ order, off, gh, jira, groups }) => {
  const layout = sidebarLayout({ order, off });
  const shown = (view: View) => viewShown(view, { off: layout.off, gh, jira });

  const actual: string[][] = ids(railGroups(layout.order, shown));

  expect(actual).toEqual(groups);
});
