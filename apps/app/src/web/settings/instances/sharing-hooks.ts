import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SHORT_NAME } from '@visor/shared/network-names';
import {
  NameCheckSchema,
  NearbyListSchema,
  PhoneSetupSchema,
  type SharingView,
  SharingViewSchema,
} from '@visor/shared/sharing';
import { post, request } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';

const SHARING_KEY = ['sharing'] as const;

const sharingOptions = queryOptions({
  queryKey: SHARING_KEY,
  queryFn: ({ signal }) => request('/api/sharing', SharingViewSchema, { signal }),
});

/** Sharing on the home network, read again now and then while it starts or fails. */
export const useSharing = () =>
  useQuery({
    ...sharingOptions,
    refetchInterval: (query) => (query.state.data?.state === 'starting' ? 2000 : 30_000),
  });

/** Whether a short network name is free. */
export const useNameCheck = (name: string, current: string | undefined) =>
  useQuery({
    queryKey: [...SHARING_KEY, 'name', name],
    queryFn: ({ signal }) =>
      request(`/api/sharing/name?name=${encodeURIComponent(name)}`, NameCheckSchema, { signal }),
    enabled: SHORT_NAME.test(name) && name !== current,
    staleTime: 10_000,
    retry: false,
  });

const useSharingChange = <Body extends object>(path: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (body: Body) => post(path, SharingViewSchema, body),
    onSuccess: (view: SharingView) => client.setQueryData(SHARING_KEY, view),
    onSettled: () => client.invalidateQueries({ queryKey: SHARING_KEY, exact: true }),
  });
};

export const useSetSharing = () => useSharingChange<{ enabled: boolean }>('/api/sharing');

export const useSetNetworkName = () => useSharingChange<{ name: string }>('/api/sharing/name');

export const useSetOwnAddress = () =>
  useSharingChange<{ address: string | null }>('/api/sharing/address');

/** Asks macOS, through the backend on this Mac, to trust Visor's certificates. */
export const useTrustOnThisMac = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: () => post('/api/sharing/trust', SharingViewSchema, {}),
    onSuccess: (view: SharingView) => client.setQueryData(SHARING_KEY, view),
    onError: (error) => toast.error("Couldn't trust Visor on this Mac", { error }),
  });
};

/** Other Visors sharing on this network, looked for again now and then. */
export const useNearby = (enabled: boolean) =>
  useQuery({
    queryKey: [...SHARING_KEY, 'nearby'],
    queryFn: ({ signal }) => request('/api/sharing/nearby', NearbyListSchema, { signal }),
    enabled,
    refetchInterval: 15_000,
    retry: false,
  });

/** A new one-time setup address and QR code for a phone, made as the dialog opens. */
export const useAddPhone = () =>
  useQuery({
    queryKey: [...SHARING_KEY, 'phone'],
    queryFn: () => post('/api/sharing/phone', PhoneSetupSchema, {}),
    gcTime: 0,
    // The code is good until the server says; a minute short of that, the dialog makes another.
    staleTime: (query) => Math.max(0, (query.state.data?.until ?? 0) - Date.now() - 60_000),
    retry: false,
  });
