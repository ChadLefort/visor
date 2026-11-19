import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CopilotServerStatus } from '@visor/shared/code/copilot';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { CopilotServerApp } from '@/server/code/lsp/copilot-route';

const KEY = ['copilot-server'] as const;
const DOWNLOAD_KEY = [...KEY, 'download'] as const;

const copilotServer = hc<CopilotServerApp>('/api')['copilot-server'];

/**
 * The server's status, downloading from the moment this page asks for it. The download's request
 * answers only when it's done, so the status is asked for twice a second meanwhile.
 */
export const useCopilotServer = () => {
  const asked = useIsMutating({ mutationKey: DOWNLOAD_KEY }) > 0;

  const query = useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => call(copilotServer.$get(undefined, { init: { signal } })),
    refetchInterval: (current) =>
      asked || current.state.data?.state === 'downloading' ? 500 : false,
  });

  const data: CopilotServerStatus | undefined =
    asked && query.data?.state !== 'downloading' ? { state: 'downloading' } : query.data;

  return { ...query, data };
};

export const useDownloadCopilotServer = () => {
  const client = useQueryClient();

  return useMutation({
    mutationKey: DOWNLOAD_KEY,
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
