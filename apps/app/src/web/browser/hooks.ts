import { useQuery, useQueryClient } from '@tanstack/react-query';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { Site } from '@visor/shared/sites/sites';
import { useEffect } from 'react';

import { useGoneConversations } from '~/web/archive/archive';
import { desktopBridge, onAnotherInstance } from '~/web/shared/desktop-bridge';

import { useOwnProfileKeys } from './profiles';
import { sitesQuery } from './sites';
import type { StartServer } from './start-page';
import { viewHandlers } from './tabs';
import { desktopBrowserSupport, syncDesktopBrowsers } from './views';

const startServers = (found: Site[]): StartServer[] =>
  found
    .filter(({ running }) => running)
    .map(({ localUrl, title, owner, localIcon }) => ({
      url: localUrl,
      title,
      ...(owner ? { owner: owner.label } : {}),
      ...(localIcon ? { icon: localIcon } : {}),
    }));

const PANE_HOST_KEY = ['desktop', 'pane-host'] as const;

const askPaneHost = async () => (await desktopBridge()?.paneHost?.()) ?? null;

export const useDesktopBrowser = () => {
  const elsewhere = onAnotherInstance();

  const paneHost =
    useQuery({
      queryKey: PANE_HOST_KEY,
      queryFn: askPaneHost,
      enabled: elsewhere && desktopBridge()?.paneHost !== undefined,
      staleTime: Infinity,
      retry: false,
    }).data ?? undefined;

  return { desktop: desktopBrowserSupport(elsewhere, paneHost), paneHost, elsewhere };
};

export type DesktopBrowser = ReturnType<typeof useDesktopBrowser>;

export const useDesktopBrowserSync = (
  { desktop, elsewhere }: Pick<DesktopBrowser, 'desktop' | 'elsewhere'>,
  dashboard?: Dashboard,
) => {
  const client = useQueryClient();
  const items = conversationsOf(dashboard);
  const browsing = items.some((item) => item.browser);

  const servers = useQuery({
    ...sitesQuery,
    enabled: desktop && browsing,
    refetchInterval: 15_000,
  });

  // The dashboard lists only open work, so only the backend's board can say a conversation is gone.
  const profileKeys = useOwnProfileKeys();
  const gone = useGoneConversations(desktop ? profileKeys : []);

  useEffect(() => {
    if (!desktop || !dashboard) return;

    const all = conversationsOf(dashboard);

    syncDesktopBrowsers(
      all,
      startServers(servers.data?.sites ?? []),
      viewHandlers(client),
      // A refused project keeps its sign-ins until the owner removes it.
      [...(dashboard.projects ?? []), ...(dashboard.refusedProjects ?? [])].map(({ path }) => path),
      gone,
      elsewhere,
    );
  }, [desktop, elsewhere, dashboard, servers.data, client, gone]);
};
