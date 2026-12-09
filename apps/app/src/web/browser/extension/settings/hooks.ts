import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { ExtensionOwnerApp } from '~/server/browser-extension/route';

const api = hc<ExtensionOwnerApp>('/api', {
  init: { credentials: 'same-origin' },
})['browser-extension'];

export const EXTENSION_PAIRINGS_KEY = ['browser-extension', 'pairings'] as const;

const pairingsOptions = queryOptions({
  queryKey: EXTENSION_PAIRINGS_KEY,
  queryFn: ({ signal }) => call(api.pairings.$get(undefined, { init: { signal } })),
  retry: false,
});

export const useExtensionPairings = () => useQuery({ ...pairingsOptions, refetchInterval: 10_000 });

export const useExtensionPaired = (enabled: boolean) =>
  useQuery({
    ...pairingsOptions,
    enabled,
    select: ({ pairings }) => pairings.some((pairing) => pairing.revokedAt === null),
  }).data === true;

export const useCreateExtensionCode = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: () => call(api.pairings.$post({ json: { approve: true } })),
    gcTime: 0,
    networkMode: 'always',
    onSuccess: () => client.invalidateQueries({ queryKey: EXTENSION_PAIRINGS_KEY }),
  });
};

export const useRevokeExtension = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => call(api.pairings[':id'].$delete({ param: { id } })),
    networkMode: 'always',
    onSuccess: () => client.invalidateQueries({ queryKey: EXTENSION_PAIRINGS_KEY }),
  });
};
