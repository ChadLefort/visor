import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  HomeAssistantSettingsView,
  HomeAssistantUpdate,
} from '@visor/shared/integrations/home-assistant';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { HomeAssistantApp } from '@/server/home-assistant/route';
import { refreshDashboard } from '@/web/data/update-dashboard';

const api = hc<HomeAssistantApp>('/api');

const HOME_ASSISTANT_KEY = ['home-assistant'] as const;

export const useHomeAssistant = () =>
  useQuery({
    queryKey: HOME_ASSISTANT_KEY,
    queryFn: ({ signal }) => call(api['home-assistant'].$get(undefined, { init: { signal } })),
  });

const useSaved = () => {
  const client = useQueryClient();

  return (saved: HomeAssistantSettingsView) => {
    client.setQueryData(HOME_ASSISTANT_KEY, saved);
    void refreshDashboard(client);
  };
};

export const useSaveHomeAssistant = () =>
  useMutation({
    retry: false,
    mutationFn: (update: HomeAssistantUpdate) =>
      call(api['home-assistant'].$post({ json: update })),
    onSuccess: useSaved(),
  });

export const useVoiceSetup = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: () => call(api['home-assistant']['voice-key'].$post()),
    onSuccess: () => void client.invalidateQueries({ queryKey: HOME_ASSISTANT_KEY }),
  });
};

export const useRemoveVoiceKey = () =>
  useMutation({
    retry: false,
    mutationFn: () => call(api['home-assistant']['voice-key'].remove.$post()),
    onSuccess: useSaved(),
  });
