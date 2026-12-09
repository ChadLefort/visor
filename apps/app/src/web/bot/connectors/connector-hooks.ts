import { queryOptions, useQueries } from '@tanstack/react-query';
import type { QueryClient, UseQueryResult } from '@tanstack/react-query';
import type { BeszelSettingsView, BeszelUpdate } from '@visor/shared/integrations/beszel';
import type { DiscordSettingsView, DiscordUpdate } from '@visor/shared/integrations/discord';
import type { GoogleSettingsView, GoogleUpdate } from '@visor/shared/integrations/google';
import type {
  HomeAssistantSettingsView,
  HomeAssistantUpdate,
} from '@visor/shared/integrations/home-assistant';
import type { ImmichSettingsView, ImmichUpdate } from '@visor/shared/integrations/immich';
import type { VaultSettingsView, VaultUpdate } from '@visor/shared/integrations/vault';
import { objectKeys } from '@visor/shared/object-keys';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { BeszelApp } from '~/server/beszel/route';
import type { DiscordApp } from '~/server/discord/route';
import type { GoogleApp } from '~/server/google/route';
import type { HomeAssistantApp } from '~/server/home-assistant/route';
import type { ImmichApp } from '~/server/immich/route';
import type { VaultApp } from '~/server/vault/route';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { SERVERS_KEY } from '~/web/servers/queries';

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

export type ConnectorViews = { [K in Connector]: Connectors[K]['view'] };

export const connectorKey = (connector: Connector) => [connector] as const;

type ConnectorApi<K extends Connector> = {
  read: (signal: AbortSignal) => Promise<ConnectorViews[K]>;
  save: (update: ConnectorUpdate<K>) => Promise<ConnectorViews[K]>;
  refresh?: (client: QueryClient) => void;
};

const beszel = hc<BeszelApp>('/api').beszel;
const discord = hc<DiscordApp>('/api').discord;
const google = hc<GoogleApp>('/api').google;
const homeAssistant = hc<HomeAssistantApp>('/api')['home-assistant'];
const immich = hc<ImmichApp>('/api').immich;
const vault = hc<VaultApp>('/api').vault;

const dashboard = (client: QueryClient) => void refreshDashboard(client);

const CONNECTORS: { [K in Connector]: ConnectorApi<K> } = {
  beszel: {
    read: (signal) => call(beszel.$get(undefined, { init: { signal } })),
    save: (update) => call(beszel.$post({ json: update })),
    refresh: (client) => void client.invalidateQueries({ queryKey: SERVERS_KEY }),
  },
  discord: {
    read: (signal) => call(discord.$get(undefined, { init: { signal } })),
    save: (update) => call(discord.$post({ json: update })),
    refresh: dashboard,
  },
  google: {
    read: (signal) => call(google.$get(undefined, { init: { signal } })),
    save: (update) => call(google.$post({ json: update })),
  },
  'home-assistant': {
    read: (signal) => call(homeAssistant.$get(undefined, { init: { signal } })),
    save: (update) => call(homeAssistant.$post({ json: update })),
    refresh: dashboard,
  },
  immich: {
    read: (signal) => call(immich.$get(undefined, { init: { signal } })),
    save: (update) => call(immich.$post({ json: update })),
  },
  vault: {
    read: (signal) => call(vault.$get(undefined, { init: { signal } })),
    save: (update) => call(vault.$post({ json: update })),
  },
};

export const CONNECTOR_IDS = objectKeys(CONNECTORS);

const connectorOptions = (connector: Connector) =>
  queryOptions({
    queryKey: connectorKey(connector),
    queryFn: ({ signal }): Promise<ConnectorViews[Connector]> => CONNECTORS[connector].read(signal),
  });

const allConnectors = (results: UseQueryResult<ConnectorViews[Connector]>[]) => ({
  error: results.find((result) => result.error)?.error,
  views: results.every((result) => result.data)
    ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Object.fromEntries can't return a mapped type, and useQueries hands back each connector's result in CONNECTOR_IDS order.
      (Object.fromEntries(
        CONNECTOR_IDS.map((connector, at) => [connector, results[at]?.data]),
      ) as ConnectorViews)
    : undefined,
});

export const useConnectors = () =>
  useQueries({ queries: CONNECTOR_IDS.map(connectorOptions), combine: allConnectors });

export const saveConnector = async <K extends Connector>(
  client: QueryClient,
  connector: K,
  update: ConnectorUpdate<K>,
) => {
  const saved = await CONNECTORS[connector].save(update);

  client.setQueryData(connectorKey(connector), saved);
  CONNECTORS[connector].refresh?.(client);

  return saved;
};
