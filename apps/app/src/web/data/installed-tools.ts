import { queryOptions, useQuery } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { InstalledToolsApp } from '~/server/integrations/installed-tools-route';

const api = hc<InstalledToolsApp>('/api');

// Installing a CLI is rare, so it's read again only every few minutes or on a reload.
export const installedToolsOptions = queryOptions({
  queryKey: ['tools'],
  queryFn: ({ signal }) => call(api.tools.$get(undefined, { init: { signal } })),
  staleTime: 5 * 60_000,
});

export const useInstalledTools = () => useQuery(installedToolsOptions).data;
