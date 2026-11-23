import { queryOptions } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { SitesApp } from '@/server/sites/route';

const sites = hc<SitesApp>('/api');

/** The sites the server lists: running servers by the conversations that started them. */
export const sitesQuery = queryOptions({
  queryKey: ['sites'],
  queryFn: ({ signal }) => call(sites.sites.$get(undefined, { init: { signal } })),
});
