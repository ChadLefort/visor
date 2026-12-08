import { expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { DASHBOARD_KEY, snapshotKey } from '~/web/data/query-keys';

import { refreshDashboard, updateDashboard } from './update-dashboard';

test('updates a present dashboard and leaves an absent one absent', () => {
  const client = new QueryClient();
  let calls = 0;

  const update = (saved: typeof dashboard) => {
    calls++;

    return { ...saved, vim: true };
  };

  updateDashboard(client, update);
  expect(calls).toBe(0);
  expect(client.getQueryData(DASHBOARD_KEY)).toBeUndefined();
  client.setQueryData(DASHBOARD_KEY, dashboard);
  updateDashboard(client, update);
  expect(calls).toBe(1);
  expect(client.getQueryData(DASHBOARD_KEY)).toEqual({ ...dashboard, vim: true });
  client.clear();
});

test('a write reads again the dashboard and the conversation it changed', async () => {
  const client = new QueryClient();
  const stale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated;

  client.setQueryData(DASHBOARD_KEY, dashboard);
  client.setQueryData(snapshotKey('chat-1'), {});
  client.setQueryData(snapshotKey('chat-2'), {});

  await refreshDashboard(client, { conversation: 'chat-1', streamed: true });
  expect(stale(DASHBOARD_KEY)).toBe(true);
  expect(stale(snapshotKey('chat-1'))).toBe(true);
  expect(stale(snapshotKey('chat-2'))).toBe(false);
  client.clear();
});
