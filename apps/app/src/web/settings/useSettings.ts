import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@visor/shared/auth';
import type { SettingsSnapshot } from '@visor/shared/settings';

import { SESSION_KEY } from '~/web/data/query-keys';
import { updateDashboard } from '~/web/data/update-dashboard';

import {
  putSettings,
  SETTINGS_KEY,
  SETTINGS_SAVE_KEY,
  settingsConflict,
  settingsOptions,
} from './data';

export const useSettings = (enabled = true) => useQuery({ ...settingsOptions, enabled });

/** Writes what the server saved everywhere the app reads it, whichever control saved it. */
export const settingsSaved = (client: QueryClient, saved: SettingsSnapshot) => {
  if (client.getQueryData<Session>(SESSION_KEY)?.authenticated === false) return;

  const previous = client.getQueryData<SettingsSnapshot>(SETTINGS_KEY);

  client.setQueryData(SETTINGS_KEY, saved);
  updateDashboard(client, (dashboard) => ({
    ...dashboard,
    sidebar: { order: saved.settings.sidebarOrder, off: saved.settings.sidebarOff },
    home: { cards: saved.settings.homeCards },
  }));

  // Queries name the settings they read, and a change to any of them reads the query again.
  void client.invalidateQueries({
    predicate: ({ meta }) =>
      meta?.settings?.some(
        (name) => JSON.stringify(previous?.settings[name]) !== JSON.stringify(saved.settings[name]),
      ) ?? false,
  });
};

export const useSaveSettings = () => {
  const client = useQueryClient();

  return useMutation({
    mutationKey: SETTINGS_SAVE_KEY,
    mutationFn: putSettings,
    retry: false,
    onMutate: () => client.cancelQueries({ queryKey: SETTINGS_KEY }),
    onSuccess: (saved) => settingsSaved(client, saved),
    onError: (error) => {
      if (settingsConflict(error)) void client.invalidateQueries({ queryKey: SETTINGS_KEY });
    },
  });
};
