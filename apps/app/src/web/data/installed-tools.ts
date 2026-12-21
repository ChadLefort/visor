import { queryOptions, useQuery } from '@tanstack/react-query';
import { QUERY_TIMING } from '@visor/shared/streams/query-timing';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { InstalledToolsApp } from '~/server/integrations/installed-tools-route';

const api = hc<InstalledToolsApp>('/api');

const INSTALLED_TOOLS_KEY = ['tools'] as const;

// Installing a CLI is rare, so it's read again only every few minutes or on a reload.
export const installedToolsOptions = queryOptions({
  queryKey: INSTALLED_TOOLS_KEY,
  queryFn: ({ signal }) => call(api.tools.$get(undefined, { init: { signal } })),
  staleTime: QUERY_TIMING.installedTools.fresh,
});

export const useInstalledTools = () => useQuery(installedToolsOptions).data;
