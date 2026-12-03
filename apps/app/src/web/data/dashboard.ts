import { queryOptions, useQuery } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { DashboardApp } from '~/server/dashboard/route';
import { fallbackPolling } from '~/web/data/event-stream';
import { DASHBOARD_KEY } from '~/web/data/query-keys';

const dashboard = hc<DashboardApp>('/api');

const dashboardOptions = queryOptions({
  queryKey: DASHBOARD_KEY,
  queryFn: ({ signal }) => call(dashboard.dashboard.$get(undefined, { init: { signal } })),
  ...fallbackPolling,
});

export const useDashboard = () => useQuery(dashboardOptions);

/**
 * One part of the dashboard, so a row re-renders only when its part changes. Only turning the read
 * off is passed on, so query defaults, like a test page's, still hold otherwise.
 */
export const useDashboardPart = <T>(select: (dashboard: Dashboard) => T, enabled = true) =>
  useQuery({ ...dashboardOptions, select, ...(enabled ? {} : { enabled }) });
