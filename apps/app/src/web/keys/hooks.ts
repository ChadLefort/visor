import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import {
  definition,
  keyActions,
  type Keybindings,
  parseKeybindings,
} from '@visor/shared/keybindings';
import { call } from '@visor/ui/api';
import { keysFor, setKeybindings } from '@visor/ui/keys/keymap';
import { toast } from '@visor/ui/toast';
import { hc } from 'hono/client';
import { useEffect } from 'react';

import type { KeybindingsApp } from '@/server/keybindings/route';
import { useDashboard } from '@/web/data/dashboard';
import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { updateDashboard } from '@/web/data/update-dashboard';
import { followVimPreference } from '@/web/keys/vim-preference';
import { desktopBridge } from '@/web/shared/desktop-bridge';
import { useMenuViews } from '@/web/views/useViews';

const api = hc<KeybindingsApp>('/api');

const MENU_ACTIONS = keyActions().filter((action) => definition(action).group === 'mac');

const menuKeys = () =>
  Object.fromEntries(MENU_ACTIONS.map((action) => [action, keysFor(action)[0] ?? '']));

/**
 * Keeps the keymap on the owner's saved keys, and the Mac app's menus with it. An empty key turns a
 * menu item's shortcut off.
 */
export const useKeymapSync = () => {
  useMenuViews();

  const dashboard = useDashboard().data;
  const saved = dashboard?.keybindings;
  const signature = JSON.stringify(saved ?? {});
  const vim = dashboard?.vim;
  const loaded = Boolean(dashboard);

  // Vim mode follows the owner's choice from any device, once the dashboard has loaded.
  useEffect(() => {
    if (loaded) followVimPreference(vim);
  }, [loaded, vim]);

  useEffect(() => {
    setKeybindings(parseKeybindings(JSON.parse(signature)) ?? {});
    desktopBridge()?.setMenuKeys(menuKeys());
  }, [signature]);
};

/**
 * Saves a change to the owner's keys; every device on this instance picks it up. Changes run one at
 * a time, each on the keys the one before saved, so quick edits in a row all stay.
 */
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
