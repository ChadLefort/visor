import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QUERY_TIMING } from '@visor/shared/streams/query-timing';
import { QUERY_ROOTS } from '@visor/shared/streams/stream-notices';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { ExtensionOwnerApp } from '~/server/browser-extension/route';

const api = hc<ExtensionOwnerApp>('/api', {
  init: { credentials: 'same-origin' },
})['browser-extension'];

const pairingsOptions = queryOptions({
  queryKey: QUERY_ROOTS.extensionPairings,
  queryFn: ({ signal }) => call(api.pairings.$get(undefined, { init: { signal } })),
  retry: false,
});

export const useExtensionPairings = () =>
  useQuery({ ...pairingsOptions, refetchInterval: QUERY_TIMING.extensionPairing.every });

export const useExtensionPaired = (enabled: boolean) =>
  useQuery({
    ...pairingsOptions,
    staleTime: QUERY_TIMING.streamed.fresh,
    enabled,
    select: ({ pairings }) => pairings.some((pairing) => pairing.revokedAt === null),
  }).data === true;

export const useCreateExtensionCode = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: () => call(api.pairings.$post({ json: { approve: true } })),
    gcTime: 0,
    networkMode: 'always',
    onSuccess: () => client.invalidateQueries({ queryKey: QUERY_ROOTS.extensionPairings }),
  });
};

export const useRevokeExtension = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => call(api.pairings[':id'].$delete({ param: { id } })),
    networkMode: 'always',
    onSuccess: () => client.invalidateQueries({ queryKey: QUERY_ROOTS.extensionPairings }),
  });
};
