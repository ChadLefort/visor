import { afterEach, expect, test } from 'bun:test';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import { LINK_RECORDS_PATH, LINK_SYNC_PATH } from '@visor/shared/link/link';
import { eventually } from '@visor/testing/eventually.fixture';

import { readWindowLook, writeWindowLook } from '~/desktop/window-look';
import { readKeybindings, saveKeybindings } from '~/server/keybindings/keybindings';
import {
  closePeers,
  context,
  holdCheckouts,
  openMac,
  openTower,
  peers,
} from '~/server/orchestration/peer-runs.fixture';
import type { Application } from '~/server/runtime/application';
import { TodoListDoc } from '~/server/todos/documents';

const checkouts = holdCheckouts();

afterEach(closePeers);

const linkedPair = async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);

  return { tower, mac };
};

const folderOf = async (app: Application) => dirname((await app.settings.file()).path);

const keysOf = (app: Application) => ({
  harness: () => app.harness,
  root: () => app.root,
  context,
});

test('a todo saved, changed and deleted on one instance is so on the other right away', async () => {
  const { tower, mac } = await linkedPair();

  await tower.link.setSync({ todos: true });

  const made = await mac.todos.createTodo({ title: 'Water the plants', notes: '' });
  const onTower = async () => (await tower.todos.findTodos([made.id])).items[0];

  await eventually(onTower);
  await tower.todos.deleteTodo(made.id, { revision: (await onTower())?.revision ?? 0 });
  await eventually(async () => !(await mac.todos.findTodos([made.id])).items.length);
  expect((await tower.todos.findTodos([made.id])).items).toEqual([]);
});

const countTrades = () => {
  let trades = 0;

  for (const [url, serve] of peers) {
    peers.set(url, (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === LINK_SYNC_PATH || pathname === LINK_RECORDS_PATH) trades += 1;

      return serve(request);
    });
  }

  return () => trades;
};

const settled = async (...apps: Application[]) => {
  for (let pass = 0; pass < 3; pass += 1) for (const app of apps) await app.link.trade();
};

test('a pushed edit settles in a few requests, and then both stay quiet', async () => {
  const { tower, mac } = await linkedPair();

  await tower.link.setSync({ todos: true, calendar: true });
  await settled(tower, mac);

  const trades = countTrades();
  const made = await mac.todos.createTodo({ title: 'Water the plants', notes: '' });

  await eventually(async () => (await tower.todos.findTodos([made.id])).items.length);
  await settled(tower, mac);

  const spent = trades();

  expect(spent).toBeGreaterThan(0);
  expect(spent).toBeLessThanOrEqual(12);
  await settled(tower, mac);
  expect(trades()).toBe(spent);
});

test('a todo stamped years ahead reaches the other as of now, and both stay quiet', async () => {
  const { tower, mac } = await linkedPair();

  await tower.link.setSync({ todos: true });

  const made = await mac.todos.createTodo({ title: 'Water the plants', notes: '' });

  await mac.root.commit(async (tx) => {
    const stored = (await tx.doc(TodoListDoc, mac.root.id)).todos[made.id];

    if (stored) {
      stored.title = 'Water the garden';
      stored.updatedAt = '2126-01-01T00:00:00.000Z';
    }
  }, context);

  const onTower = async () => (await tower.todos.findTodos([made.id])).items[0];

  await eventually(async () => (await onTower())?.title === 'Water the garden');
  expect(Date.parse((await onTower())?.updatedAt ?? '')).toBeLessThan(Date.now() + 6 * 60_000);
  await settled(tower, mac);

  const trades = countTrades();

  await settled(tower, mac);
  expect(trades()).toBe(0);
});

test('a setting that came while config.json had a typo is taken once the file reads again', async () => {
  const { tower, mac } = await linkedPair();
  const { path } = await mac.settings.file();
  const good = await readFile(path, 'utf8');

  await settled(tower, mac);
  await writeFile(path, '{ "settings": ');
  await tower.settings.appearance.update(() => ({ ...DEFAULT_APPEARANCE, theme: 'dracula' }));
  await settled(tower, mac);
  expect((await mac.settings.appearance.read()).theme).not.toBe('dracula');

  await writeFile(path, good);
  await eventually(async () => (await mac.settings.appearance.read()).theme === 'dracula');
});

test('a shared setting changed on one instance reaches the other right away, wherever it is kept', async () => {
  const { tower, mac } = await linkedPair();
  const bindings = { 'app.sidebar': ['Mod+b'] };
  const look = { opacity: 0.6, blur: 20 };

  await mac.settings.appearance.update(() => ({ ...DEFAULT_APPEARANCE, theme: 'dracula' }));
  await eventually(async () => (await tower.settings.appearance.read()).theme === 'dracula');

  await saveKeybindings(keysOf(tower), { bindings });
  await eventually(async () => Bun.deepEquals(await readKeybindings(keysOf(mac)), bindings));

  await writeWindowLook(await folderOf(mac), look);
  await eventually(async () => Bun.deepEquals(await readWindowLook(await folderOf(tower)), look));
});
