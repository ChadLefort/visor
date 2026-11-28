import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { McpClient } from '@visor/shared/agent-mcp';
import type { McpTier } from '@visor/shared/tool-catalog';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { McpClientsApp } from '@/server/mcp/clients-route';

const mcpClientsApi = hc<McpClientsApp>('/api');

export const mcpClientsQuery = queryOptions({
  queryKey: ['mcp-clients'],
  queryFn: async ({ signal }) =>
    (await call(mcpClientsApi['mcp-clients'].$get(undefined, { init: { signal } }))).clients,
});

/** Makes a client, whose token comes back this once and is the caller's to keep or forget. */
export const useCreateMcpClient = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (body: { name: string; tier: McpTier; password: string }) =>
      call(mcpClientsApi['mcp-clients'].$post({ json: body })),
    // The answer holds the token, so the mutation cache drops it as soon as nothing watches it.
    gcTime: 0,
    onSuccess: ({ client: created }) => {
      client.setQueryData<McpClient[]>(mcpClientsQuery.queryKey, (current) => [
        ...(current ?? []),
        created,
      ]);
    },
    onSettled: () => client.invalidateQueries({ queryKey: mcpClientsQuery.queryKey }),
  });
};

export const useRevokeMcpClient = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (name: string) =>
      call(mcpClientsApi['mcp-clients'].revoke.$post({ json: { name } })),
    onSuccess: (_, name) => {
      client.setQueryData<McpClient[]>(mcpClientsQuery.queryKey, (current) =>
        (current ?? []).filter((item) => item.name !== name),
      );
    },
    onSettled: () => client.invalidateQueries({ queryKey: mcpClientsQuery.queryKey }),
  });
};
