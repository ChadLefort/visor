import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MEMORY_SETTING_KEYS } from '@visor/shared/agents/memory';
import type { MemoryFiles } from '@visor/shared/agents/memory';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { MemoryApp } from '~/server/memory/route';

const api = hc<MemoryApp>('/api');

const MEMORY_KEY = ['memory'] as const;

export const useMemory = () =>
  useQuery({
    queryKey: MEMORY_KEY,
    meta: { settings: MEMORY_SETTING_KEYS },
    queryFn: ({ signal }) => call(api.memory.$get(undefined, { init: { signal } })),
  });

export const useSaveMemory = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (files: Partial<MemoryFiles>) => call(api.memory.$post({ json: files })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: MEMORY_KEY });
    },
  });
};
