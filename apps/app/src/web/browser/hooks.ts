import { useQuery, useQueryClient } from '@tanstack/react-query';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import type { DevServer } from '@visor/shared/dev-servers';
import type { Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useEffect } from 'react';

import type { BrowserApp } from '@/server/browser/route';
import { useGoneConversations } from '@/web/archive/archive';

import { useOwnProfileKeys } from './profiles';
import type { StartServer } from './start-page';
import { viewHandlers } from './tabs';
import { syncDesktopBrowsers } from './views';

const browser = hc<BrowserApp>('/api');

// A proxy name on the default port doesn't say which local server it reaches, so it matches none.
const portOf = (origin: string) => {
  try {
    const { port } = new URL(origin);

    return port ? Number(port) : undefined;
  } catch {
    return undefined;
  }
};

// A server a ticket's workspace started says which ticket, so the card reads as more than a port.
const withOwners = (servers: DevServer[], items: Ticket[]): StartServer[] =>
  servers.map((server) => {
    const owner = items.find((item) =>
      item.services?.some((service) => portOf(service.origin) === server.port),
    );

    return { ...server, ...(owner ? { owner: `${owner.key} · ${owner.summary}` } : {}) };
  });

/** Keeps the desktop app's browser views in step with the tickets' tabs and the local servers. */
export const useDesktopBrowserSync = (desktop: boolean, dashboard?: Dashboard) => {
  const client = useQueryClient();
  const items = conversationsOf(dashboard);
  const browsing = items.some((item) => item.browser);

  const servers = useQuery({
    queryKey: ['dev-servers'],
    queryFn: ({ signal }) => call(browser['dev-servers'].$get(undefined, { init: { signal } })),
    enabled: desktop && browsing,
    refetchInterval: 15_000,
  });

  // Only the backend's board says a conversation with sign-ins here is gone; the dashboard lists
  // open work, so one it doesn't list may be archived, or brought back on another device.
  const profileKeys = useOwnProfileKeys();
  const gone = useGoneConversations(desktop ? profileKeys : []);

  useEffect(() => {
    if (!desktop || !dashboard) return;

    const all = conversationsOf(dashboard);

    syncDesktopBrowsers(
      all,
      withOwners(servers.data ?? [], all),
      viewHandlers(client),
      // A refused project keeps its sign-ins until the owner removes it.
      [...(dashboard.projects ?? []), ...(dashboard.refusedProjects ?? [])].map(({ path }) => path),
      gone,
    );
  }, [desktop, dashboard, servers.data, client, gone]);
};
