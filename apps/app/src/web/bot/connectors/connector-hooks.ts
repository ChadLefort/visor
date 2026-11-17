import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BeszelSettingsView, BeszelUpdate } from '@visor/shared/integrations/beszel';
import type { DiscordSettingsView, DiscordUpdate } from '@visor/shared/integrations/discord';
import type { GoogleSettingsView, GoogleUpdate } from '@visor/shared/integrations/google';
import type {
  HomeAssistantSettingsView,
  HomeAssistantUpdate,
} from '@visor/shared/integrations/home-assistant';
import type { ImmichSettingsView, ImmichUpdate } from '@visor/shared/integrations/immich';
import type { VaultSettingsView, VaultUpdate } from '@visor/shared/integrations/vault';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { BeszelApp } from '@/server/beszel/route';
import type { DiscordApp } from '@/server/discord/route';
import type { GoogleApp } from '@/server/google/route';
import type { HomeAssistantApp } from '@/server/home-assistant/route';
import type { ImmichApp } from '@/server/immich/route';
import type { VaultApp } from '@/server/vault/route';
import { refreshDashboard } from '@/web/data/update-dashboard';

type Connectors = {
  beszel: { view: BeszelSettingsView; update: BeszelUpdate };
  discord: { view: DiscordSettingsView; update: DiscordUpdate };
  google: { view: GoogleSettingsView; update: GoogleUpdate };
  'home-assistant': { view: HomeAssistantSettingsView; update: HomeAssistantUpdate };
  immich: { view: ImmichSettingsView; update: ImmichUpdate };
  vault: { view: VaultSettingsView; update: VaultUpdate };
};

type Connector = keyof Connectors;

type ConnectorApi<K extends Connector> = {
  read: (signal: AbortSignal) => Promise<Connectors[K]['view']>;
  save: (update: Connectors[K]['update']) => Promise<Connectors[K]['view']>;
  /** Reads again what shows the saved settings outside the connector. */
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
    // Servers reads the hub that was just saved, or none.
    refresh: (client) => void client.invalidateQueries({ queryKey: ['servers'] }),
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

/** A connector's saved settings. */
export const useConnector = <K extends Connector>(connector: K) =>
  useQuery({ queryKey: [connector], queryFn: ({ signal }) => CONNECTORS[connector].read(signal) });

export const useSaveConnector = <K extends Connector>(connector: K) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (update: Connectors[K]['update']) => CONNECTORS[connector].save(update),
    onSuccess: (saved: Connectors[K]['view']) => {
      client.setQueryData([connector], saved);
      CONNECTORS[connector].refresh?.(client);
    },
  });
};
