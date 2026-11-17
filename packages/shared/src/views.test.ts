import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { keyActions } from './keybindings';
import { SettingsValuesSchema } from './settings';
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
  expect(order.filter((entry) => entry !== DIVIDER)).toHaveLength(
    VIEWS.filter(({ retired }) => !retired).length,
  );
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

test('the Board is retired: offered nowhere and left out of an order that names it, yet its page opens', () => {
  const board = VIEWS.find(({ id }) => id === 'board');

  if (!board) throw new Error('missing the Board');

  expect(viewShown(board, { gh: true, jira: true })).toBe(false);
  // Someone who turned it off before it retired still reaches its page, with no switch to undo.
  expect(viewShown(board, { off: ['board'], gh: true, jira: true })).toBe(false);
  expect(viewOn('board', ['board'])).toBe(true);
  // Its Go key goes with it, though it's never turned off; other views' only when they are.
  expect([...offActions([])]).toEqual(['mac.go-board']);
  expect([...offActions(['calendar'])].sort()).toEqual(['mac.go-board', 'mac.go-calendar']);
  expect(railOrder(['board', 'chat', DIVIDER, 'conversation'])).not.toContain('board');
  // An owner who turned it off or placed it keeps settings that still read.
  expect(
    z.safeParse(SettingsValuesSchema.shape.sidebarOff, ['board', 'bot']).success &&
      z.safeParse(SettingsValuesSchema.shape.sidebarOrder, ['chat', 'board']).success,
  ).toBe(true);
  expect(sidebarLayout({ order: ['board', 'chat'], off: ['board'] })).toEqual({
    order: ['board', 'chat'],
    off: ['board'],
  });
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
