import { afterEach, expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';

import { sharedStatePath } from '@visor/cli-shared/cli/state';

import { keepChoices, readChoices } from './keep-choices';
import { createChatStore } from './store';
import type { ChatStore } from './store';

const leaving: (() => void)[] = [];

afterEach(async () => {
  for (const leave of leaving.splice(0)) leave();

  await rm(sharedStatePath('chat-window.json'), { force: true });
});

const openWindow = () => {
  const store = createChatStore(readChoices());

  leaving.push(
    keepChoices(store, (error) => {
      throw error;
    }),
  );

  return store;
};

const WIDE = { width: 160, height: 40 };
const SMALL = { width: 90, height: 40 };

const alertsBecome = (store: ChatStore, wanted: boolean) =>
  new Promise<void>((resolve) => {
    const check = () => {
      if (store.getState().alerts === wanted) resolve();
    };

    store.subscribe(check);
    check();
  });

const untilWatching = async (store: ChatStore) => {
  const { getState } = openWindow();
  const toggling = setInterval(() => getState().setAlerts(!getState().alerts), 50);

  await alertsBecome(store, true);
  clearInterval(toggling);
  getState().setAlerts(false);
  await alertsBecome(store, false);
};

test('alerts turned on or off in one window change in every window', async () => {
  const older = openWindow();
  const newer = openWindow();

  await untilWatching(older);
  await untilWatching(newer);

  older.getState().setAlerts(true);
  await alertsBecome(newer, true);
  newer.getState().setAlerts(false);
  await alertsBecome(older, false);
  expect(readChoices().alerts).toBe(false);
});

test('folding a group in one window leaves the alerts another turned on', () => {
  const older = openWindow();
  const newer = openWindow();

  newer.getState().setAlerts(true);
  older.getState().foldGroup('/work/blog', true);
  expect(readChoices()).toEqual({ alerts: true, foldedGroups: ['/work/blog'] });
});

test('groups folded and unfolded in two windows are all remembered', () => {
  openWindow().getState().foldGroup('/work/old', true);

  const older = openWindow();
  const newer = openWindow();

  older.getState().foldGroup('/work/blog', true);
  newer.getState().foldGroup('/work/shop', true);
  older.getState().foldGroup('/work/old', false);
  expect(readChoices().foldedGroups).toEqual(['/work/blog', '/work/shop']);
});

test('chats hidden in a wide window stay hidden in the next one, until they are shown', () => {
  const first = openWindow().getState();

  first.resize(WIDE);
  first.showSidebar(false);

  const next = openWindow().getState();

  expect(next.sidebar).toBe(false);
  next.resize(WIDE);
  next.showSidebar(true);
  expect(openWindow().getState().sidebar).toBeUndefined();
});

test('looking at the chats in a small window changes nothing for the next one', () => {
  const small = openWindow().getState();

  small.resize(SMALL);
  small.showSidebar(true);
  small.showSidebar(false);
  expect(openWindow().getState().sidebar).toBeUndefined();

  const wide = openWindow().getState();

  wide.resize(WIDE);
  wide.showSidebar(false);
  small.showSidebar(true);
  expect(openWindow().getState().sidebar).toBe(false);
});
