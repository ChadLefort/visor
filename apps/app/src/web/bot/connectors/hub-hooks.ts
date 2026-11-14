import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BeszelSettingsView, BeszelUpdate } from '@visor/shared/integrations/beszel';
import type { ImmichSettingsView, ImmichUpdate } from '@visor/shared/integrations/immich';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { BeszelApp } from '@/server/beszel/route';
import type { ImmichApp } from '@/server/immich/route';

type Hubs = {
  beszel: { view: BeszelSettingsView; update: BeszelUpdate };
  immich: { view: ImmichSettingsView; update: ImmichUpdate };
};

type Hub = keyof Hubs;

type HubApi<K extends Hub> = {
  read: (signal: AbortSignal) => Promise<Hubs[K]['view']>;
  save: (update: Hubs[K]['update']) => Promise<Hubs[K]['view']>;
  /** Queries that read what the hub saved. */
  readers: readonly (readonly string[])[];
};

const beszel = hc<BeszelApp>('/api').beszel;
const immich = hc<ImmichApp>('/api').immich;

const HUBS: { [K in Hub]: HubApi<K> } = {
  beszel: {
    read: (signal) => call(beszel.$get(undefined, { init: { signal } })),
    save: (update) => call(beszel.$post({ json: update })),
    // Servers reads the hub that was just saved, or none.
    readers: [['servers']],
  },
  immich: {
    read: (signal) => call(immich.$get(undefined, { init: { signal } })),
    save: (update) => call(immich.$post({ json: update })),
    readers: [],
  },
};

/** A hub connector's saved settings, Beszel's or Immich's. */
export const useHub = <K extends Hub>(hub: K) =>
  useQuery({ queryKey: [hub], queryFn: ({ signal }) => HUBS[hub].read(signal) });

export const useSaveHub = <K extends Hub>(hub: K) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (update: Hubs[K]['update']) => HUBS[hub].save(update),
    onSuccess: (saved: Hubs[K]['view']) => {
      client.setQueryData([hub], saved);

      for (const queryKey of HUBS[hub].readers) void client.invalidateQueries({ queryKey });
    },
  });
};
