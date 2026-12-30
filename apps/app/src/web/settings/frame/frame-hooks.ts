import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient, UseMutationOptions } from '@tanstack/react-query';
import type { FrameSettingsView } from '@visor/frame-shared/wire/frame';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { FrameOwnerApp } from '~/server/frame/route';

export const frameApi = hc<FrameOwnerApp>('/api', { init: { credentials: 'same-origin' } })[
  'frame-settings'
];

export const FRAME_KEY = ['frame-settings'] as const;

export const useFrameSettings = () =>
  useQuery({
    queryKey: FRAME_KEY,
    queryFn: ({ signal }) => call(frameApi.$get(undefined, { init: { signal } })),
    refetchInterval: 10_000,
  });

type FrameMutation<Input, Output> = Pick<UseMutationOptions<Output, Error, Input>, 'gcTime'> & {
  mutationFn: (input: Input) => Promise<Output>;
  onSuccess: (client: QueryClient, output: Output) => unknown;
};

const useFrameMutation = <Input, Output>({
  onSuccess,
  ...options
}: FrameMutation<Input, Output>) => {
  const client = useQueryClient();

  return useMutation({
    ...options,
    networkMode: 'always',
    onSuccess: (output) => onSuccess(client, output),
  });
};

const reloadFrame = (client: QueryClient) => client.invalidateQueries({ queryKey: FRAME_KEY });

const showFrame = (client: QueryClient, view: FrameSettingsView) =>
  client.setQueryData(FRAME_KEY, view);

export const useCreateFrameSetup = () =>
  useFrameMutation({
    gcTime: 0,
    mutationFn: () => call(frameApi.setup.$post()),
    onSuccess: reloadFrame,
  });

export const useRevokeFrame = () =>
  useFrameMutation({
    mutationFn: (id: string) => call(frameApi.devices[':id'].$delete({ param: { id } })),
    onSuccess: reloadFrame,
  });

export const useRenameFrame = () =>
  useFrameMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      call(frameApi.devices[':id'].$post({ param: { id }, json: { name } })),
    onSuccess: reloadFrame,
  });

export const useFrameEntities = () =>
  useQuery({
    queryKey: [...FRAME_KEY, 'entities'],
    queryFn: ({ signal }) => call(frameApi.entities.$get(undefined, { init: { signal } })),
    staleTime: 60_000,
  });

export const useFrameAlbums = () =>
  useQuery({
    queryKey: [...FRAME_KEY, 'albums'],
    queryFn: ({ signal }) => call(frameApi.albums.$get(undefined, { init: { signal } })),
    staleTime: 60_000,
  });

export const useUploadFrameApp = () =>
  useFrameMutation({
    mutationFn: (file: Blob) =>
      call(
        frameApi.app.$post(undefined, {
          init: {
            body: file,
            headers: { 'Content-Type': 'application/vnd.android.package-archive' },
          },
        }),
      ),
    onSuccess: showFrame,
  });

export const useSendFrameUpdate = () =>
  useFrameMutation({
    mutationFn: ({ id, reinstall }: { id: string; reinstall: boolean }) =>
      call(
        frameApi.devices[':id'].update.$post({
          param: { id },
          json: reinstall ? { reinstall } : {},
        }),
      ),
    onSuccess: showFrame,
  });
