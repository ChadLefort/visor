import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import { savedLinks } from '~/server/link/link-state.fixture';
import { openTemporaryApplication } from '~/server/runtime/temporary-application.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  mock.restore();
});

const following = () => {
  const self = 'https://pi-mac.example.test';

  const links = savedLinks([
    { url: 'https://visor-tower.example.test', name: 'Tower' },
    { url: self, name: 'Mac' },
  ]);

  return {
    ...links.row(self),
    shared: { sync: { value: { todos: true, calendar: false }, at: 1 } },
  };
};

test('the dashboard says which synced reminders this instance holds, and that the leader is away', async () => {
  spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Fixture peers are offline.'));

  const { app, close } = await openTemporaryApplication({
    config: { jiraProjects: {} },
    secrets: createMemorySecretRows({ link: following() }),
  });

  cleanups.push(close);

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
