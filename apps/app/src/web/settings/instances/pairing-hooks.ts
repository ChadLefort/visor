import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PairingView } from '@visor/shared/link';
import type { Nearby } from '@visor/shared/sharing';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { LinkApp } from '@/server/link/route';

import { LINK_KEY } from './link-keys';

const pairing = hc<LinkApp>('/api').link.pairing;

const PAIRING_KEY = [...LINK_KEY, 'pairing'] as const;

export const usePairing = () =>
  useQuery({
    queryKey: PAIRING_KEY,
    queryFn: ({ signal }) => call(pairing.$get(undefined, { init: { signal } })),
    refetchInterval: (query) => {
      const view = query.state.data;

      const going = [view?.outgoing, ...(view?.incoming ?? [])].some(
        (side) => side && side.state !== 'linked' && side.state !== 'failed',
      );

      return going ? 1500 : 5000;
    },
    retry: false,
  });

/**
 * Tells this instance the owner has Settings, Instances open, again each minute while it stays
 * open. Only then does it take another Visor's request to link.
 */
export const useReadyToLink = () =>
  useQuery({
    queryKey: [...PAIRING_KEY, 'ready'],
    queryFn: () => call(pairing.ready.$post()),
    refetchInterval: 60_000,
    gcTime: 0,
    retry: false,
  });

const usePairingChange = <Input>(send: (input: Input) => Promise<PairingView>) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: send,
    onSuccess: (view: PairingView) => {
      client.setQueryData(PAIRING_KEY, view);
      void client.invalidateQueries({ queryKey: LINK_KEY, exact: true });
    },
  });
};

export const useStartPairing = () =>
  usePairingChange(({ id, ca, url, local }: Nearby) =>
    call(pairing.$post({ json: { id, ca, url, ...(local ? { local } : {}) } })),
  );

/** The owner typed the six digits another Visor shows. */
export const useEnterPairingCode = () =>
  usePairingChange((code: string) => call(pairing.code.$post({ json: { code } })));

export const useConfirmPairing = () =>
  usePairingChange((id: string) => call(pairing.confirm.$post({ json: { id } })));

export const useCancelPairing = () =>
  usePairingChange((id: string) => call(pairing.cancel.$post({ json: { id } })));
