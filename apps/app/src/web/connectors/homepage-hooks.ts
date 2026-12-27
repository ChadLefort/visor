import { useMutation, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { HomepageApp } from '~/server/homepage/route';

import { connectorKey } from './connector-hooks';

const api = hc<HomepageApp>('/api');

const HOMEPAGE_KEY = connectorKey('homepage');

export const useCreateHomepageKey = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: () => call(api.homepage.key.$post()),
    onSuccess: () => client.invalidateQueries({ queryKey: HOMEPAGE_KEY }),
  });
};

export const useRemoveHomepageKey = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: () => call(api.homepage.key.remove.$post()),
    onSuccess: (saved) => client.setQueryData(HOMEPAGE_KEY, saved),
  });
};
