import type { McpClient } from '@visor/shared/tools/agent-mcp';

import type { McpIdentity } from './tokens';

export const createClientRequests = () => {
  const live = new Map<string, Set<() => void>>();

  const endingsOf = (identity: McpIdentity) => {
    const endings =
      (identity.kind === 'client' ? live.get(identity.client.id) : undefined) ?? new Set();

    if (identity.kind === 'client') live.set(identity.client.id, endings);

    return endings;
  };

  return {
    open: (identity: McpIdentity, { signal: dropped }: Request) => {
      const endings = endingsOf(identity);
      const removed = new AbortController();
      // oxlint-disable-next-line visor/comments -- Bun never frees an AbortSignal.any whose listener reaches its source, and the SDK leaves one on each 2025 request
      const request = new AbortController();
      const calls: Promise<unknown>[] = [];
      const drop = () => request.abort();

      const end = () => {
        removed.abort();
        drop();
      };

      endings.add(end);

      if (dropped.aborted) drop();
      else dropped.addEventListener('abort', drop, { once: true });

      return {
        signal: request.signal,
        removed: removed.signal,
        track: <T>(call: Promise<T>) => {
          calls.push(call);

          return call;
        },
        answered: () => {
          dropped.removeEventListener('abort', drop);
          void Promise.allSettled(calls).then(() => endings.delete(end));
        },
      };
    },
    keep: (clients: readonly Pick<McpClient, 'id'>[]) => {
      const kept = new Set(clients.map(({ id }) => id));

      for (const [id, endings] of live) {
        if (kept.has(id)) continue;

        live.delete(id);

        for (const end of endings) end();
      }
    },
  };
};

export type ClientRequest = ReturnType<ReturnType<typeof createClientRequests>['open']>;
