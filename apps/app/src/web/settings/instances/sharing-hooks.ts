import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { SHORT_NAME } from '@visor/shared/network-names';
import type { SharingView } from '@visor/shared/sharing';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';
import { hc } from 'hono/client';

import type { SharingApp } from '~/server/sharing/route';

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

const nameCheckOptions = (name: string) =>
  queryOptions({
    queryKey: [...SHARING_KEY, 'name', name],
    queryFn: ({ signal }) => call(sharing.name.$get({ query: { name } }, { init: { signal } })),
  });

export const useNameCheck = (name: string, current: string | undefined) =>
  useQuery({
    ...nameCheckOptions(name),
    enabled: SHORT_NAME.test(name) && name !== current,
    staleTime: 10_000,
    retry: false,
  });

/** Whether the name field's own check found `name` taken. Unknown counts as not, and setName checks again. */
export const checkedTaken = (client: QueryClient, name: string) =>
  client.getQueryData(nameCheckOptions(name).queryKey)?.available === false;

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

export const useTrustOnThisMac = () =>
  useSharingChange(() => call(sharing.trust.$post()), "Couldn't trust Visor on this Mac");

/** The owner compared the changed group authority's SHA-256 and takes it. */
export const useConfirmAuthority = () =>
  useSharingChange(
    (json: { fingerprint: string }) => call(sharing.authority.confirm.$post({ json })),
    "Couldn't take the group's new certificates",
  );

export const useNearby = () =>
  useQuery({
    queryKey: [...SHARING_KEY, 'nearby'],
    queryFn: ({ signal }) => call(sharing.nearby.$get(undefined, { init: { signal } })),
    refetchInterval: 15_000,
    retry: false,
  });

export const useAddPhone = () =>
  useQuery({
    queryKey: [...SHARING_KEY, 'phone'],
    queryFn: () => call(sharing.phone.$post()),
    gcTime: 0,
    staleTime: (query) =>
      Math.max(0, (query.state.data?.until ?? 0) - query.state.dataUpdatedAt - 60_000),
    retry: false,
  });
