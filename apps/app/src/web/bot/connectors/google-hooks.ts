import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GoogleSettingsView, GoogleUpdate } from '@visor/shared/integrations/google';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { GoogleApp } from '@/server/google/route';

const api = hc<GoogleApp>('/api');

const GOOGLE_KEY = ['google'] as const;

export const useGoogle = () =>
  useQuery({
    queryKey: GOOGLE_KEY,
    queryFn: ({ signal }) => call(api.google.$get(undefined, { init: { signal } })),
  });

export const useSaveGoogle = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (update: GoogleUpdate) => call(api.google.$post({ json: update })),
    onSuccess: (saved: GoogleSettingsView) => client.setQueryData(GOOGLE_KEY, saved),
  });
};
