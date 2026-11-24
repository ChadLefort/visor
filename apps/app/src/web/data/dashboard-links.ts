import { hashKey, type QueryClient } from '@tanstack/react-query';
import { type Dashboard, linkedPullUrls } from '@visor/shared/dashboard';

import { DASHBOARD_KEY } from './query-keys';

const DASHBOARD_HASH = hashKey(DASHBOARD_KEY);

const linkedOf = (dashboard: Dashboard) => [...linkedPullUrls(dashboard)].toSorted().join('\n');

/** Reads again every query whose `meta.links` reads the pull requests conversations link, when the dashboard's links change. */
export const watchDashboardLinks = (client: QueryClient) => {
  let seen: string | undefined;

  return client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;

    if (event.query.queryHash !== DASHBOARD_HASH) return;

    const dashboard = client.getQueryData<Dashboard>(DASHBOARD_KEY);

    if (!dashboard) return;

    const linked = linkedOf(dashboard);

    if (seen !== undefined && linked !== seen) {
      void client.invalidateQueries({ predicate: ({ meta }) => meta?.links === true });
    }

    seen = linked;
  });
};
