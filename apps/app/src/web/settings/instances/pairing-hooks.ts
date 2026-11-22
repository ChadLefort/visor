import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PairingView } from '@visor/shared/link';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { LinkApp } from '@/server/link/route';

import { LINK_KEY } from './link-keys';

const pairing = hc<LinkApp>('/api').link.pairing;

const PAIRING_KEY = [...LINK_KEY, 'pairing'] as const;

/**
 * Linking with a code, as this instance sees it: one it started and one another started. Read
 * often while one is going, so the other side's answer shows within moments.
 */
export const usePairing = () =>
  useQuery({
    queryKey: PAIRING_KEY,
    queryFn: ({ signal }) => call(pairing.$get(undefined, { init: { signal } })),
    refetchInterval: (query) => {
      const view = query.state.data;

      const going = [view?.outgoing, view?.incoming].some(
        (side) => side && side.state !== 'linked' && side.state !== 'failed',
      );

      return going ? 1500 : 5000;
    },
    retry: false,
  });

const usePairingChange = (send: (id: string) => Promise<PairingView>) => {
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

/** Starts linking with a Visor found nearby, by its id. */
export const useStartPairing = () =>
  usePairingChange((id) => call(pairing.$post({ json: { id } })));

export const useConfirmPairing = () =>
  usePairingChange((id) => call(pairing.confirm.$post({ json: { id } })));

export const useCancelPairing = () =>
  usePairingChange((id) => call(pairing.cancel.$post({ json: { id } })));
