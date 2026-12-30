import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { parseKeybindings } from '@visor/shared/navigation/keybindings';
import type { Keybindings } from '@visor/shared/navigation/keybindings';
import { call } from '@visor/ui/api';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';
import { useEffect } from 'react';

import type { KeybindingsApp } from '~/server/keybindings/route';
import { useDashboard } from '~/web/data/dashboard';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { updateDashboard } from '~/web/data/update-dashboard';
import { followVimPreference } from '~/web/keys/vim-preference';

const api = hc<KeybindingsApp>('/api');

export const useKeymapSync = () => {
  const dashboard = useDashboard().data;
  const saved = dashboard?.keybindings;
  const signature = JSON.stringify(saved ?? {});
  const vim = dashboard?.vim;
  const loaded = Boolean(dashboard);

  useEffect(() => {
    if (loaded) followVimPreference(vim);
  }, [loaded, vim]);

  useEffect(() => {
    setKeybindings(parseKeybindings(JSON.parse(signature)) ?? {});
  }, [signature]);
};

export const useSaveKeybindings = () => {
  const client = useQueryClient();

  return useMutation({
    scope: { id: 'keybindings' },
    mutationFn: (change: (bindings: Keybindings) => Keybindings) => {
      const saved = client.getQueryData<Dashboard>(DASHBOARD_KEY)?.keybindings;

      return call(
        api.keybindings.$post({ json: { bindings: change(parseKeybindings(saved) ?? {}) } }),
      );
    },
    onSuccess: (keybindings) => {
      setKeybindings(keybindings);
      updateDashboard(client, (dashboard) => ({ ...dashboard, keybindings }));
    },
    onError: (error) => toast.error("Couldn't save your keys", { error }),
  });
};
