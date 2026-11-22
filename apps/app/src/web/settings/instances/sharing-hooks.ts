import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SHORT_NAME } from '@visor/shared/network-names';
import type { SharingView } from '@visor/shared/sharing';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';
import { hc } from 'hono/client';

import type { SharingApp } from '@/server/sharing/route';

const sharing = hc<SharingApp>('/api').sharing;

const SHARING_KEY = ['sharing'] as const;

const sharingOptions = queryOptions({
  queryKey: SHARING_KEY,
  queryFn: ({ signal }) => call(sharing.$get(undefined, { init: { signal } })),
});

export const useSharing = () =>
  useQuery({
    ...sharingOptions,
    refetchInterval: (query) => (query.state.data?.state === 'starting' ? 2000 : 30_000),
  });

export const useNameCheck = (name: string, current: string | undefined) =>
  useQuery({
    queryKey: [...SHARING_KEY, 'name', name],
    queryFn: ({ signal }) => call(sharing.name.$get({ query: { name } }, { init: { signal } })),
    enabled: SHORT_NAME.test(name) && name !== current,
    staleTime: 10_000,
    retry: false,
  });

const useSharingChange = <Body>(send: (body: Body) => Promise<SharingView>, failure?: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: send,
    onSuccess: (view: SharingView) => client.setQueryData(SHARING_KEY, view),
    onError: (error) => {
      if (failure) toast.error(failure, { error });
    },
    onSettled: () => client.invalidateQueries({ queryKey: SHARING_KEY, exact: true }),
  });
};

export const useSetSharing = () =>
  useSharingChange((json: { enabled: boolean }) => call(sharing.$post({ json })));

export const useSetNetworkName = () =>
  useSharingChange((json: { name: string }) => call(sharing.name.$post({ json })));

export const useSetOwnAddress = () =>
  useSharingChange((json: { address: string | null }) => call(sharing.address.$post({ json })));

/** Asks macOS, through the backend on this Mac, to trust Visor's certificates. */
export const useTrustOnThisMac = () =>
  useSharingChange(() => call(sharing.trust.$post()), "Couldn't trust Visor on this Mac");

export const useNearby = (enabled: boolean) =>
  useQuery({
    queryKey: [...SHARING_KEY, 'nearby'],
    queryFn: ({ signal }) => call(sharing.nearby.$get(undefined, { init: { signal } })),
    enabled,
    refetchInterval: 15_000,
    retry: false,
  });

/** A new one-time setup address and QR code for a phone, made as the dialog opens. */
export const useAddPhone = () =>
  useQuery({
    queryKey: [...SHARING_KEY, 'phone'],
    queryFn: () => call(sharing.phone.$post()),
    gcTime: 0,
    // The code is good until the server says; a minute short of that, the dialog makes another.
    staleTime: (query) =>
      Math.max(0, (query.state.data?.until ?? 0) - query.state.dataUpdatedAt - 60_000),
    retry: false,
  });
