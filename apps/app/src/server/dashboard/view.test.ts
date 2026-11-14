import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { eventually } from '@visor/testing/eventually.fixture';

import { hashKey } from '@/server/auth/key-hash';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { type LinkConfig, newKey } from '@/server/link/config';
import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  mock.restore();
});

// This instance, Mac, follows Tower in a group that syncs to-dos but not the calendar.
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
