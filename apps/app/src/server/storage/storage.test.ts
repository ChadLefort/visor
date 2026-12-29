import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import type { ConversationId } from '@earendil-works/pi-durable';
import type { StorageRemoved, StorageView } from '@visor/shared/profile/storage';
import { Hono } from 'hono';

import { failure } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { setArchived } from '~/server/archive/archive';
import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createRemovedHistory } from '~/server/chats/removed-history';
import { storeLocalTask } from '~/server/local-tasks/local-tasks.fixture';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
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
  const { options, faux } = createFixtureModels();

  const app = await openFixtureApplication({
    config: loadConfig({ VISOR_DATABASE: database }),
    storage: await store.openStorage(),
    removedHistory: createRemovedHistory(store),
    storageRows: rows,
    modelOptions: options,
  });

  cleanups.push(() => app.close());

  const api = new Hono<ApiEnv>().onError(failure).route('/api', createStorageRoutes(app.storage));

  return { app, api, rows, store, faux };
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

const archive = (app: Application, key: string, archived = true) =>
  setArchived(
    { harness: () => app.harness, root: () => app.root, context: BACKGROUND_CONTEXT },
    { key, archived },
  );

const read = async (api: Hono<ApiEnv>) =>
  (await (await api.request('/api/storage')).json()) as StorageView;

const post = (api: Hono<ApiEnv>, part: string, keys: string[]) =>
  api.request(`/api/storage/${part}/remove`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys }),
  });

const remove = async (api: Hono<ApiEnv>, part: string, keys: string[]) =>
  (await (await post(api, part, keys)).json()) as StorageRemoved;

const keysOf = ({ parts }: StorageView, part: string) =>
  parts.find(({ id }) => id === part)?.remove?.keys ?? [];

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

  const { view, kept } = await remove(api, 'screenshots', keysOf(await read(api), 'screenshots'));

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

  const { view } = await remove(api, 'archived', keysOf(await read(api), 'archived'));

  expect(sizes(view).archived).toBe(0);
  expect(await app.conversations.conversationId(open.key)).toBe(open.id);
  await expect(app.conversations.conversationId(archived.key)).rejects.toThrow();
});

test('only the archived chats the page listed are removed, and only while they are archived', async () => {
  const { app, api } = await openApp();
  const listed = await startChat(app, 'Draw a heron.');
  const unarchived = await startChat(app, 'Draw a walrus.');
  const later = await startChat(app, 'Draw an otter.');

  await archive(app, listed.key);
  await archive(app, unarchived.key);

  const keys = keysOf(await read(api), 'archived');

  expect(keys.toSorted()).toEqual([listed.key, unarchived.key].toSorted());

  await archive(app, unarchived.key, false);
  await archive(app, later.key);

  const { view, kept } = await remove(api, 'archived', keys);

  expect(kept).toEqual([]);
  expect(keysOf(view, 'archived')).toEqual([later.key]);
  expect(await app.conversations.conversationId(unarchived.key)).toBe(unarchived.id);
  await expect(app.conversations.conversationId(listed.key)).rejects.toThrow();
});

test('an archived chat that answered again is an open one', async () => {
  const { app, api } = await openApp();
  const { key, id } = await startChat(app, 'Draw a heron.');
  const conversation = await app.harness.conversation(id, BACKGROUND_CONTEXT);

  await archive(app, key);
  await conversation?.submit({ type: 'input', content: 'Now a walrus.' }, BACKGROUND_CONTEXT);
  await conversation?.waitForIdle(BACKGROUND_CONTEXT);

  expect(keysOf(await read(api), 'archived')).toEqual([]);

  await remove(api, 'archived', [key]);

  expect(await app.conversations.conversationId(key)).toBe(id);
});

test('an archived chat that is still working stays, and the answer says so', async () => {
  const { app, api, faux } = await openApp();
  const held = Promise.withResolvers<AssistantMessage>();

  faux.setResponses([() => held.promise]);

  const { key } = await app.chats.createChat(
    { content: 'Draw a heron.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  const id = await app.conversations.conversationId(key);

  await archive(app, key);

  expect(keysOf(await read(api), 'archived')).toEqual([]);

  const { kept } = await remove(api, 'archived', [key]);

  expect(kept).toEqual([expect.stringContaining("it's still working")]);
  expect(await app.conversations.conversationId(key)).toBe(id);

  held.resolve(fauxAssistantMessage('Done.'));
  await settleChat(app, key);
});

test('removing an archived local task takes it off the task list and deletes its messages', async () => {
  const { app, api, store } = await openApp();

  const task = await storeLocalTask(app, {
    title: 'Draw a heron',
    body: 'Use only the supplied notes.',
  });

  await app.localTasks.startLocalTask(task.id, { revision: task.revision }, FIXTURE_OWNER);

  const id = await app.conversations.conversationId(task.id);

  await (await app.harness.conversation(id, BACKGROUND_CONTEXT))?.waitForIdle(BACKGROUND_CONTEXT);
  await archive(app, task.id);

  const { kept } = await remove(api, 'archived', [task.id]);

  expect(kept).toEqual([]);
  expect((await app.dashboard()).localTasks).toEqual([]);
  expect(
    store.connection.query('SELECT id FROM entries WHERE conversation_id = ?').all(id),
  ).toEqual([]);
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

  expect((await post(api, 'messages', [])).status).toBe(404);
});
