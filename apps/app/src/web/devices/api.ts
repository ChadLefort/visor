import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { VideoFormat } from '@visor/shared/devices/devices';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { DevicesApp } from '~/server/devices/route';

const API = '/api';

export const devicesApi = hc<DevicesApp>(API);

const device = devicesApi.devices[':id'];

// oxlint-disable-next-line visor/comments -- Hono client keeps params raw and drops base
// The browser loads these itself. Hono's client leaves a param as it is and drops the base from a path.
const deviceParam = (id: string) => ({ param: { id: encodeURIComponent(id) } });

export const videoPath = (id: string, format: VideoFormat) =>
  `${API}${device.video.$path({ ...deviceParam(id), query: { format } })}`;

export const screenshotPath = (id: string) => `${API}${device.screenshot.$path(deviceParam(id))}`;

const DEVICES_KEY = ['devices'] as const;

export const devicesQuery = queryOptions({
  queryKey: DEVICES_KEY,
  queryFn: ({ signal }) => call(devicesApi.devices.$get(undefined, { init: { signal } })),
  // Booting and shutting down from elsewhere, like Xcode, shows up while the panel is open.
  refetchInterval: 10_000,
});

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
