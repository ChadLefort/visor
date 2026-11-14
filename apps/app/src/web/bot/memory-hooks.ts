import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MemoryFiles } from '@visor/shared/memory';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { MemoryApp } from '@/server/memory/route';

const api = hc<MemoryApp>('/api');

const MEMORY_KEY = ['memory'] as const;

export const useMemory = () =>
  useQuery({
    queryKey: MEMORY_KEY,
    queryFn: ({ signal }) => call(api.memory.$get(undefined, { init: { signal } })),
  });

export const useSaveMemory = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (files: Partial<MemoryFiles>) => call(api.memory.$post({ json: files })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: MEMORY_KEY });
    },
  });
};
