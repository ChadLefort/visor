import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId } from '@earendil-works/pi-durable';
import type { StorageRemoved, StorageView } from '@visor/shared/profile/storage';
import { Hono } from 'hono';

import { failure } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { setArchived } from '~/server/archive/archive';
import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createRemovedHistory } from '~/server/chats/removed-history';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createStorageRoutes } from './route';
import { createStorageRows, removeImagesBefore } from './rows';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const MB = 1024 ** 2;

const openApp = async () => {
  const { store, database, close } = await createAuthFixture();

  cleanups.push(close);

  const rows = createStorageRows(store);

  const app = await openFixtureApplication({
    config: loadConfig({ VISOR_DATABASE: database }),
    storage: await store.openStorage(),
    removedHistory: createRemovedHistory(store),
    storageRows: rows,
    modelOptions: createFixtureModels().options,
  });

  cleanups.push(() => app.close());

  const api = new Hono<ApiEnv>().onError(failure).route('/api', createStorageRoutes(app.storage));

  return { app, api, rows };
};

const addScreenshot = (app: Application, id: ConversationId, bytes: number, timestamp: number) =>
  app.harness.commit(
    (tx) =>
      tx.appendEntry(id, {
        kind: 'test.screenshot',
        model: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Look at the heron.' },
              { type: 'image', mimeType: 'image/png', data: 'A'.repeat(bytes) },
            ],
            timestamp,
          },
        ],
      }),
    BACKGROUND_CONTEXT,
  );

const startChat = async (app: Application, content: string) => {
  const { key } = await app.chats.createChat({ content, mode: 'folder' }, FIXTURE_OWNER);
  const id = await app.conversations.conversationId(key);

  await (await app.harness.conversation(id, BACKGROUND_CONTEXT))?.waitForIdle(BACKGROUND_CONTEXT);

  return { key, id };
};

const archive = (app: Application, key: string) =>
  setArchived(
    { harness: () => app.harness, root: () => app.root, context: BACKGROUND_CONTEXT },
    { key, archived: true },
  );

const read = async (api: Hono<ApiEnv>) =>
  (await (await api.request('/api/storage')).json()) as StorageView;

const remove = async (api: Hono<ApiEnv>, part: string) =>
  (await (
    await api.request(`/api/storage/${part}`, { method: 'DELETE' })
  ).json()) as StorageRemoved;

const sizes = ({ parts }: StorageView) =>
  Object.fromEntries(parts.map(({ id, bytes }) => [id, bytes]));

const wordsOf = async (app: Application, id: ConversationId) => {
  const conversation = await app.harness.conversation(id, BACKGROUND_CONTEXT);

  const page = await conversation?.entries(
    { order: 'ascending' },
    100,
    undefined,
    BACKGROUND_CONTEXT,
  );

  return JSON.stringify(page?.items);
};

test('open chats, their screenshots and archived chats are counted apart, and add up', async () => {
  const { app, api } = await openApp();
  const open = await startChat(app, 'Draw a heron.');
  const archived = await startChat(app, 'Draw a walrus.');

  await addScreenshot(app, open.id, 2 * MB, 1);
  await addScreenshot(app, archived.id, 3 * MB, 1);
  await archive(app, archived.key);

  const view = await read(api);
  const { archived: put, screenshots, messages, rest } = sizes(view);

  expect(screenshots).toBe(2 * MB);
  expect(put).toBeGreaterThan(3 * MB);
  expect(messages).toBeLessThan(MB);
  expect((put ?? 0) + (screenshots ?? 0) + (messages ?? 0) + (rest ?? 0)).toBe(view.used);
  expect(view.largest).toEqual([expect.objectContaining({ key: open.key, screenshots: 2 * MB })]);
  expect(view.diskFree).toBeGreaterThan(0);
});

test('removing screenshots keeps the words around them, and leaves archived chats alone', async () => {
  const { app, api } = await openApp();
  const open = await startChat(app, 'Draw a heron.');
  const archived = await startChat(app, 'Draw a walrus.');

  await addScreenshot(app, open.id, 2 * MB, 1);
  await addScreenshot(app, archived.id, 3 * MB, 1);
  await archive(app, archived.key);

  const { view, kept } = await remove(api, 'screenshots');

  expect(kept).toEqual([]);
  expect(sizes(view).screenshots).toBe(0);
  expect(sizes(view).archived).toBeGreaterThan(3 * MB);
  expect(await wordsOf(app, open.id)).toContain('Look at the heron.');
  expect(await wordsOf(app, open.id)).not.toContain('"type":"image"');
});

test('removing archived chats leaves the open ones', async () => {
  const { app, api } = await openApp();
  const open = await startChat(app, 'Draw a heron.');
  const archived = await startChat(app, 'Draw a walrus.');

  await archive(app, archived.key);

  const { view } = await remove(api, 'archived');

  expect(sizes(view).archived).toBe(0);
  expect(await app.conversations.conversationId(open.key)).toBe(open.id);
  await expect(app.conversations.conversationId(archived.key)).rejects.toThrow();
});

test('trimming removes only the screenshots from before', async () => {
  const { app, rows } = await openApp();
  const { id } = await startChat(app, 'Draw a heron.');

  await addScreenshot(app, id, MB, 1000);
  await addScreenshot(app, id, 2 * MB, 3000);
  await removeImagesBefore(rows, 2000);

  expect((await rows.measure()).images.map(({ bytes }) => bytes)).toEqual([2 * MB]);
});

test('a part that has no removal is refused', async () => {
  const { api } = await openApp();

  expect((await api.request('/api/storage/messages', { method: 'DELETE' })).status).toBe(404);
});
