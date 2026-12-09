import { queryOptions } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { SitesApp } from '~/server/sites/route';

const sites = hc<SitesApp>('/api');
const SITES_KEY = ['sites'] as const;

export const sitesQuery = queryOptions({
  queryKey: SITES_KEY,
  queryFn: ({ signal }) => call(sites.sites.$get(undefined, { init: { signal } })),
});
