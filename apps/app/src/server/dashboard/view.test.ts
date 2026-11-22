import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { PANE_LINK_PATH } from '@visor/shared/browser-pane-relay';
import { eventually } from '@visor/testing/eventually.fixture';

import { hashKey } from '@/server/auth/key-hash';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { type LinkConfig, newKey } from '@/server/link/config';
import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  mock.restore();
});

// This instance, Mac, follows Tower in a group that syncs todos but not the calendar.
const following = (): LinkConfig => {
  const key = newKey();
  const self = 'https://pi-mac.example.test';
  const leader = 'https://visor-tower.example.test';

  return {
    self,
    key,
    group: {
      master: leader,
      members: [
        { url: leader, name: 'Tower', keyHash: hashKey(newKey()) },
        { url: self, name: 'Mac', keyHash: hashKey(key) },
      ],
      at: 1,
    },
    shared: { sync: { value: { todos: true, calendar: false }, at: 1 } },
    invites: [],
  };
};

test('the dashboard says which synced reminders this instance holds, and that the leader is away', async () => {
  spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Fixture peers are offline.'));

  const root = await mkdtemp(join(tmpdir(), 'visor-dashboard-held-'));

  const app = await openFixtureApplication({
    config: { ...loadConfig(), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    secrets: createMemorySecretRows({ link: following() }),
  });

  cleanups.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  // The leader never answers, so the first round with it fails.
  const switches = await eventually(
    async () => {
      const { reminderNotices } = await app.dashboard();

      return reminderNotices?.held?.away && reminderNotices;
    },
    { message: 'The dashboard never said the leader is away.' },
  );

  expect(switches).toEqual({
    events: true,
    todos: true,
    homeAssistant: false,
    held: { todos: true, events: false, away: true },
  });
});

test("a chat's pane on the computer whose window shows it is on the board at once, even while that computer hangs", async () => {
  // Never answers, and ignores the abort: a read that waited on it would never end.
  const hanging = Promise.withResolvers<Response>();
  const id = '0b5e8f4e-3c1a-4d2b-9f6e-7a8b9c0d1e2f';
  const partition = 'persist:visor-linked-0123456789abcdef-0123456789abcdef';
  const browser = { id, url: '', tabs: [{ id, url: '', title: '' }], active: id, partition };

  const answer = async (input: RequestInfo | URL) => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;

    if (path === `${PANE_LINK_PATH}/open`) return Response.json({ browser });

    if (path === `${PANE_LINK_PATH}/state`) return hanging.promise;

    throw new TypeError('Fixture peers are offline.');
  };

  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(answer, { preconnect: fetch.preconnect }),
  );

  const root = await mkdtemp(join(tmpdir(), 'visor-dashboard-pane-'));

  const app = await openFixtureApplication({
    config: { ...loadConfig({ JIRA_WORKSPACE: root }), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    secrets: createMemorySecretRows({ link: following() }),
    jiraReader: async () => [],
  });

  cleanups.push(async () => {
    hanging.resolve(Response.json({ browsers: {} }));
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Pane', description: '' });
  await settleChat(app, 'PROJ-1');

  const release = app.browser.connectWindow({ paneHost: 'https://visor-tower.example.test' });

  cleanups.push(async () => release?.());
  await app.browser.openBrowser('PROJ-1');

  await app.dashboard();

  const { tickets, capabilities } = await app.dashboard();

  expect(tickets.find((ticket) => ticket.key === 'PROJ-1')?.browser).toMatchObject({
    id,
    partition,
    host: { name: 'Tower' },
  });
  expect(capabilities.chrome).toBe(true);
});
