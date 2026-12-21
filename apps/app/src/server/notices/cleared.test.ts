import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { NewChatSchema } from '@visor/shared/chats/chats';
import { priorityItems } from '@visor/shared/needs-you/priority';
import { taskNotices } from '@visor/shared/notifications/notices';
import { eventually } from '@visor/testing/eventually.fixture';

import { clearNotices, markCompletionViewed, parseClearNotices } from '~/server/notices/cleared';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-notices-'));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return app;
};

const waitingNotice = (app: Awaited<ReturnType<typeof openApp>>) =>
  eventually(async () => taskNotices(await app.dashboard())[0], {
    interval: 50,
    message: 'The ticket never needed the owner.',
  });

test('a cleared notice leaves the dashboard, and only notices that exist stay cleared', async () => {
  const app = await openApp();

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'A ticket', description: '' });

  const notice = await waitingNotice(app);

  expect(await clearNotices(app.notices, { ids: [notice.id, 'PROJ-9:completed'] })).toEqual([
    notice.id,
  ]);
  expect(taskNotices(await app.dashboard())).toEqual([]);
  expect(await clearNotices(app.notices, { ids: [notice.id] })).toEqual([notice.id]);
});

test('clearing needs a list of notice ids', () => {
  expect(() => parseClearNotices({})).toThrow('Provide');
  expect(() => parseClearNotices({ ids: [1] })).toThrow('Provide');
});

test('a finished chat reports unseenCompletion on its snapshot and clears from Needs you once seen', async () => {
  const app = await openApp();

  const chat = await app.chats.createChat(
    NewChatSchema.parse({ content: 'Summarize today', mode: 'folder' }),
    FIXTURE_OWNER,
  );

  const before = await eventually(
    async () => {
      const snapshot = await app.conversations.snapshot(chat.key);

      return snapshot.ticket.completion ? snapshot : undefined;
    },
    { interval: 50, message: 'The chat never finished.' },
  );

  expect(before.ticket.unseenCompletion).toBe(true);
  expect(priorityItems(await app.dashboard()).waiting.map(({ key }) => key)).toContain(chat.key);

  const completion = before.ticket.completion!.id;

  expect(await markCompletionViewed(app.notices, { key: chat.key, completion })).toEqual({
    key: chat.key,
    completion,
    viewed: true,
  });

  const after = await app.conversations.snapshot(chat.key);

  expect(after.ticket.unseenCompletion).toBeUndefined();
  expect(priorityItems(await app.dashboard()).waiting.map(({ key }) => key)).not.toContain(
    chat.key,
  );
});
