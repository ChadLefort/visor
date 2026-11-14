import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { VaultSettingsView, VaultUpdate } from '@visor/shared/integrations/vault';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { VaultApp } from '@/server/vault/route';

const api = hc<VaultApp>('/api');

const VAULT_KEY = ['vault'] as const;

export const useVault = () =>
  useQuery({
    queryKey: VAULT_KEY,
    queryFn: ({ signal }) => call(api.vault.$get(undefined, { init: { signal } })),
  });

export const useSaveVault = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (update: VaultUpdate) => call(api.vault.$post({ json: update })),
    onSuccess: (saved: VaultSettingsView) => client.setQueryData(VAULT_KEY, saved),
  });
};
