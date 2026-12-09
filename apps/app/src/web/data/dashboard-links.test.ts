import { expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { pullHistoryOptions, pullsOptions } from '~/web/github/queries';

import { watchDashboardLinks } from './dashboard-links';

const URL = 'https://github.com/example/site/pull/7';

const withChat = (pullRequests: { number: number; url: string }[]): Dashboard => ({
  ...dashboard,
  chats: [{ key: 'chat-1', results: [], pullRequests } as unknown as Ticket],
});

test('linking or unlinking a pull request reads the GitHub lists again, and nothing else does', async () => {
  const client = new QueryClient();
  const stop = watchDashboardLinks(client);
  const lists = [pullsOptions, pullHistoryOptions('merged'), pullHistoryOptions('closed')];

  const read = () =>
    Promise.all(
      lists.map((options) =>
        client.query({
          ...options,
          queryFn: async () => ({ login: 'owner', authored: [], reviewing: [] }),
        }),
      ),
    );

  const stale = () => lists.map(({ queryKey }) => client.getQueryState(queryKey)?.isInvalidated);

  client.setQueryData(DASHBOARD_KEY, withChat([]));
  await read();

  client.setQueryData(DASHBOARD_KEY, { ...withChat([]), vim: true });
  expect(stale()).toEqual([false, false, false]);

  client.setQueryData(DASHBOARD_KEY, withChat([{ number: 7, url: URL }]));
  expect(stale()).toEqual([true, true, true]);

  await read();
  client.setQueryData(DASHBOARD_KEY, withChat([]));
  expect(stale()).toEqual([true, true, true]);

  stop();
  client.clear();
});
