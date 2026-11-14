import { queryOptions, useQuery } from '@tanstack/react-query';
import type { CliCapability } from '@visor/shared/cli-capabilities';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { InstalledToolsApp } from '@/server/integrations/installed-tools-route';

const api = hc<InstalledToolsApp>('/api');

// Installing a CLI is rare, so it's read again only every few minutes or on a reload.
export const installedToolsOptions = queryOptions({
  queryKey: ['tools'],
  queryFn: ({ signal }) => call(api.tools.$get(undefined, { init: { signal } })),
  staleTime: 5 * 60_000,
});

/**
 * Which CLIs the views need are installed: GitHub needs gh, and a sandboxed cron needs the machine's
 * sandbox. Unknown while the backend answers, so nothing appears and then vanishes.
 */
export const useInstalledTools = () => useQuery(installedToolsOptions).data;

/** Whether the app's visor offers `capability`, like deploys; false until the backend answers. */
export const useCliOffers = (capability: CliCapability) =>
  useInstalledTools()?.cli.includes(capability) === true;
