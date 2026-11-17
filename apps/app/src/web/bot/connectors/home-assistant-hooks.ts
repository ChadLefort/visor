import { useMutation, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { HomeAssistantApp } from '@/server/home-assistant/route';
import { refreshDashboard } from '@/web/data/update-dashboard';

const api = hc<HomeAssistantApp>('/api');

const HOME_ASSISTANT_KEY = ['home-assistant'] as const;

export const useVoiceSetup = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: () => call(api['home-assistant']['voice-key'].$post()),
    onSuccess: () => void client.invalidateQueries({ queryKey: HOME_ASSISTANT_KEY }),
  });
};

export const useRemoveVoiceKey = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: () => call(api['home-assistant']['voice-key'].remove.$post()),
    onSuccess: (saved) => {
      client.setQueryData(HOME_ASSISTANT_KEY, saved);
      void refreshDashboard(client);
    },
  });
};
