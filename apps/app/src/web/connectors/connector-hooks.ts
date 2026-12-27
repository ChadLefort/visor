import { queryOptions, useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { BeszelSettingsView, BeszelUpdate } from '@visor/shared/integrations/beszel';
import { CONNECTING_POLL_MS } from '@visor/shared/integrations/connection';
import type { ConnectorId } from '@visor/shared/integrations/connector-words';
import type { DiscordSettingsView, DiscordUpdate } from '@visor/shared/integrations/discord';
import type { GoogleSettingsView, GoogleUpdate } from '@visor/shared/integrations/google';
import type {
  HomeAssistantSettingsView,
  HomeAssistantUpdate,
} from '@visor/shared/integrations/home-assistant';
import type { HomepageSettingsView } from '@visor/shared/integrations/homepage';
import type { ImmichSettingsView, ImmichUpdate } from '@visor/shared/integrations/immich';
import type { VaultSettingsView, VaultUpdate } from '@visor/shared/integrations/vault';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { BeszelApp } from '~/server/beszel/route';
import type { DiscordApp } from '~/server/discord/route';
import type { GoogleApp } from '~/server/google/route';
import type { HomeAssistantApp } from '~/server/home-assistant/route';
import type { HomepageApp } from '~/server/homepage/route';
import type { ImmichApp } from '~/server/immich/route';
import type { VaultApp } from '~/server/vault/route';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { HOME_WEATHER_KEY } from '~/web/home/weather';
import { SERVERS_KEY } from '~/web/servers/queries';
import { FRAME_KEY } from '~/web/settings/frame/frame-hooks';

type Connectors = {
  beszel: { view: BeszelSettingsView; update: BeszelUpdate };
  discord: { view: DiscordSettingsView; update: DiscordUpdate };
  google: { view: GoogleSettingsView; update: GoogleUpdate };
  'home-assistant': { view: HomeAssistantSettingsView; update: HomeAssistantUpdate };
  immich: { view: ImmichSettingsView; update: ImmichUpdate };
  vault: { view: VaultSettingsView; update: VaultUpdate };
};

export type Connector = keyof Connectors;

export type ConnectorUpdate<K extends Connector> = Connectors[K]['update'];

export type ConnectorViews = { [K in Connector]: Connectors[K]['view'] } & {
  homepage: HomepageSettingsView;
};

export const connectorKey = (connector: ConnectorId) => [connector] as const;

const beszel = hc<BeszelApp>('/api').beszel;
const discord = hc<DiscordApp>('/api').discord;
const google = hc<GoogleApp>('/api').google;
const homeAssistant = hc<HomeAssistantApp>('/api')['home-assistant'];
const homepage = hc<HomepageApp>('/api').homepage;
const immich = hc<ImmichApp>('/api').immich;
const vault = hc<VaultApp>('/api').vault;

const READS: { [K in ConnectorId]: (signal: AbortSignal) => Promise<ConnectorViews[K]> } = {
  beszel: (signal) => call(beszel.$get(undefined, { init: { signal } })),
  discord: (signal) => call(discord.$get(undefined, { init: { signal } })),
  google: (signal) => call(google.$get(undefined, { init: { signal } })),
  'home-assistant': (signal) => call(homeAssistant.$get(undefined, { init: { signal } })),
  homepage: (signal) => call(homepage.$get(undefined, { init: { signal } })),
  immich: (signal) => call(immich.$get(undefined, { init: { signal } })),
  vault: (signal) => call(vault.$get(undefined, { init: { signal } })),
};

const SAVES: { [K in Connector]: (update: ConnectorUpdate<K>) => Promise<ConnectorViews[K]> } = {
  beszel: (update) => call(beszel.$post({ json: update })),
  discord: (update) => call(discord.$post({ json: update })),
  google: (update) => call(google.$post({ json: update })),
  'home-assistant': (update) => call(homeAssistant.$post({ json: update })),
  immich: (update) => call(immich.$post({ json: update })),
  vault: (update) => call(vault.$post({ json: update })),
};

const dashboard = (client: QueryClient) => void refreshDashboard(client);

const REFRESHES: { [K in Connector]?: (client: QueryClient) => void } = {
  beszel: (client) => void client.invalidateQueries({ queryKey: SERVERS_KEY }),
  discord: dashboard,
  'home-assistant': (client) => {
    dashboard(client);
    void client.invalidateQueries({ queryKey: HOME_WEATHER_KEY });
    void client.invalidateQueries({ queryKey: [...FRAME_KEY, 'entities'] });
  },
  immich: (client) => void client.invalidateQueries({ queryKey: FRAME_KEY }),
};

export const connectorOptions = <K extends ConnectorId>(connector: K) =>
  queryOptions({
    queryKey: connectorKey(connector),
    queryFn: ({ signal }) => READS[connector](signal),
    refetchInterval: ({ state }) =>
      state.data?.connection.state === 'connecting' && CONNECTING_POLL_MS,
  });

export const problemOf = (view: ConnectorViews[ConnectorId]) => {
  if (view.connection.state !== 'error') return undefined;

  const reason = 'status' in view ? view.status?.error : undefined;

  return reason ?? view.connection.text;
};

export const useConnectorProblems = <K extends ConnectorId>(connectors: readonly K[]) =>
  useQueries({
    queries: connectors.map((connector) => connectorOptions(connector)),
    combine: (results) =>
      results.flatMap(({ data }, at) => {
        const connector = connectors[at];
        const reason = data && problemOf(data);

        return connector && reason ? [{ connector, reason }] : [];
      }),
  });

export const useSaveConnector = <K extends Connector>(connector: K) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (update: ConnectorUpdate<K>) => SAVES[connector](update),
    onSuccess: (saved) => {
      client.setQueryData(connectorKey(connector), saved);
      REFRESHES[connector]?.(client);
    },
  });
};
