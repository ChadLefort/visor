import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type PairingView, PairingViewSchema } from '@visor/shared/link';
import { post, request } from '@visor/ui/api';

// Kept apart from the rest of linking's hooks, since every page's prompt reads it.
const LINK_KEY = ['link'] as const;
const PAIRING_KEY = ['link', 'pairing'] as const;

/**
 * Linking with a code, as this instance sees it: one it started and one another started. Read
 * often while one is going, so the other side's answer shows within moments.
 */
export const usePairing = (enabled: boolean) =>
  useQuery({
    queryKey: PAIRING_KEY,
    queryFn: ({ signal }) => request('/api/link/pairing', PairingViewSchema, { signal }),
    enabled,
    refetchInterval: (query) => {
      const view = query.state.data;

      const going = [view?.outgoing, view?.incoming].some(
        (side) => side && side.state !== 'linked' && side.state !== 'failed',
      );

      return going ? 1500 : 5000;
    },
    retry: false,
  });

const usePairingChange = (path: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (id: string) => post(path, PairingViewSchema, { id }),
    onSuccess: (view: PairingView) => {
      client.setQueryData(PAIRING_KEY, view);
      void client.invalidateQueries({ queryKey: LINK_KEY, exact: true });
    },
  });
};

/** Starts linking with a Visor found nearby, by its id. */
export const useStartPairing = () => usePairingChange('/api/link/pairing');

export const useConfirmPairing = () => usePairingChange('/api/link/pairing/confirm');

export const useCancelPairing = () => usePairingChange('/api/link/pairing/cancel');
