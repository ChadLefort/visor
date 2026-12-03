import { hashKey } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { linkedPullUrls } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';

import { DASHBOARD_KEY } from './query-keys';

const DASHBOARD_HASH = hashKey(DASHBOARD_KEY);

const linkedOf = (dashboard: Dashboard) => [...linkedPullUrls(dashboard)].toSorted().join('\n');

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
