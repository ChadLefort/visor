import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { DevicesApp } from '@/server/devices/route';

export const devicesApi = hc<DevicesApp>('/api');

export const devicesQuery = queryOptions({
  queryKey: ['devices'],
  queryFn: ({ signal }) => call(devicesApi.devices.$get(undefined, { init: { signal } })),
  // Booting and shutting down from elsewhere, like Xcode, shows up while the panel is open.
  refetchInterval: 10_000,
});

/** Boot and shut down: each refreshes the list, since a device's state or id changed. */
export const useDeviceAction = (action: 'boot' | 'shutdown') => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const route = devicesApi.devices[':id'][action];

      return (await call(route.$post({ param: { id } }))).id;
    },
    onSettled: () => client.invalidateQueries({ queryKey: devicesQuery.queryKey }),
  });
};
