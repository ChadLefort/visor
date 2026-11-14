import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { HomepageApp } from '@/server/homepage/route';

const api = hc<HomepageApp>('/api');

const HOMEPAGE_KEY = ['homepage'] as const;

export const useHomepage = () =>
  useQuery({
    queryKey: HOMEPAGE_KEY,
    queryFn: ({ signal }) => call(api.homepage.$get(undefined, { init: { signal } })),
  });

export const useCreateHomepageKey = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: () => call(api.homepage.key.$post()),
    onSuccess: () => client.setQueryData(HOMEPAGE_KEY, { keySet: true }),
  });
};

export const useRemoveHomepageKey = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: () => call(api.homepage.key.remove.$post()),
    onSuccess: (saved) => client.setQueryData(HOMEPAGE_KEY, saved),
  });
};
