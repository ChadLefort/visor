import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { CopilotServerApp } from '@/server/code/lsp/copilot-route';

const KEY = ['copilot-server'] as const;

const copilotServer = hc<CopilotServerApp>('/api')['copilot-server'];

export const useCopilotServer = () =>
  useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => call(copilotServer.$get(undefined, { init: { signal } })),
  });

export const useDownloadCopilotServer = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: () => call(copilotServer.$post()),
    onSuccess: (status) => client.setQueryData(KEY, status),
  });
};

export const useRemoveCopilotServer = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: () => call(copilotServer.$delete()),
    onSuccess: (status) => client.setQueryData(KEY, status),
  });
};
