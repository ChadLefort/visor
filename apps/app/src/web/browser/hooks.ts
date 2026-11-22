import { useQuery, useQueryClient } from '@tanstack/react-query';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import type { DevServer } from '@visor/shared/dev-servers';
import type { Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useEffect } from 'react';

import type { BrowserApp } from '@/server/browser/route';
import { useGoneConversations } from '@/web/archive/archive';
import { usePaneHost } from '@/web/shared/desktop-bridge';

import { useOwnProfileKeys } from './profiles';
import type { StartServer } from './start-page';
import { viewHandlers } from './tabs';
import { desktopBrowserSupport, syncDesktopBrowsers } from './views';

const browser = hc<BrowserApp>('/api');

// A service is the server at its proxy name, or the one on its port when it has no proxy name.
const serves = (origin: string, server: DevServer) => {
  try {
    const { host, port } = new URL(origin);

    return host === new URL(server.url).host || (port !== '' && Number(port) === server.port);
  } catch {
    return false;
  }
};

// A server a ticket's workspace started says which ticket, so the card reads as more than an
// address: every worktree's client has the same title.
const withOwners = (servers: DevServer[], items: Ticket[]): StartServer[] =>
  servers.map((server) => {
    const owner = items.find((item) =>
      item.services?.some((service) => serves(service.origin, server)),
    );

    return { ...server, ...(owner ? { owner: `${owner.key} · ${owner.summary}` } : {}) };
  });

/** Whether this page draws the browser pane, and where this computer is on another instance's page. */
export const useDesktopBrowser = () => {
  const paneHost = usePaneHost();

  return { desktop: desktopBrowserSupport(paneHost), paneHost };
};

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
