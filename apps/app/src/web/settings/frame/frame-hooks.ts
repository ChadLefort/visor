import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { FrameOwnerApp } from '@/server/frame/route';

export const frameApi = hc<FrameOwnerApp>('/api', { init: { credentials: 'same-origin' } })[
  'frame-settings'
];

export const FRAME_KEY = ['frame-settings'] as const;

/** Settings, Frame: paired frames, the owner's choices and whether LAN sharing is on. */
export const useFrameSettings = () =>
  useQuery({
    queryKey: FRAME_KEY,
    queryFn: ({ signal }) => call(frameApi.$get(undefined, { init: { signal } })),
    // A frame pairing, or LAN sharing turned on, shows without a reload.
    refetchInterval: 10_000,
  });

// A frame that pairs with the new code shows under Where it shows as soon as it does.
export const useCreateFrameSetup = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    gcTime: 0,
    networkMode: 'always',
    mutationFn: () => call(frameApi.setup.$post()),
    onSuccess: () => client.invalidateQueries({ queryKey: FRAME_KEY }),
  });
};

export const useRevokeFrame = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: (id: string) => call(frameApi.devices[':id'].$delete({ param: { id } })),
    onSuccess: () => client.invalidateQueries({ queryKey: FRAME_KEY }),
  });
};

export const useRenameFrame = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      call(frameApi.devices[':id'].$post({ param: { id }, json: { name } })),
    onSuccess: () => client.invalidateQueries({ queryKey: FRAME_KEY }),
  });
};

export const useFrameEntities = () =>
  useQuery({
    queryKey: [...FRAME_KEY, 'entities'],
    queryFn: ({ signal }) => call(frameApi.entities.$get(undefined, { init: { signal } })),
    staleTime: 60_000,
  });

export const useFrameAlbums = (enabled: boolean) =>
  useQuery({
    queryKey: [...FRAME_KEY, 'albums'],
    queryFn: ({ signal }) => call(frameApi.albums.$get(undefined, { init: { signal } })),
    enabled,
    staleTime: 60_000,
  });

// The APK goes as the request's body, which Visor streams to disk, as a build machine's curl sends it.
export const useUploadFrameApp = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: (file: Blob) =>
      call(
        frameApi.app.$post(undefined, {
          init: {
            body: file,
            headers: { 'Content-Type': 'application/vnd.android.package-archive' },
          },
        }),
      ),
    onSuccess: (view) => client.setQueryData(FRAME_KEY, view),
  });
};

export const useSendFrameUpdate = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: ({ id, reinstall }: { id: string; reinstall: boolean }) =>
      call(
        frameApi.devices[':id'].update.$post({
          param: { id },
          json: reinstall ? { reinstall } : {},
        }),
      ),
    onSuccess: (view) => client.setQueryData(FRAME_KEY, view),
  });
};
