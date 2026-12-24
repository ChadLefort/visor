import { environmentManager, QueryClient, queryOptions } from '@tanstack/react-query';

import { resultData } from './result';
import type { Result } from './result';

// oxlint-disable-next-line visor/comments -- how TanStack Query treats a terminal
// Without a window TanStack Query takes itself for a server, where no refetchInterval runs.
environmentManager.setIsServer(() => false);

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

type Reading = { signal: AbortSignal };

export const resultQuery = <T>(
  queryKey: readonly unknown[],
  read: (reading: Reading) => Promise<Result<T>>,
) => queryOptions({ queryKey, queryFn: async (reading) => resultData(await read(reading)) });

const SETTLES_MS = 200;
const FRESH_MS = 30_000;

type ItemQueryOptions<T> = {
  key: readonly unknown[];
  read: () => Promise<Result<T>>;
  passing?: boolean;
};

export const itemQuery = <T>({ key, read, passing = false }: ItemQueryOptions<T>) => ({
  ...resultQuery(key, async ({ signal }) => {
    // oxlint-disable-next-line visor/comments -- each read starts a gh or jira process
    // Moving down a list lights one item after another, so only the one you stop on is read.
    if (passing) await Bun.sleep(SETTLES_MS);

    signal.throwIfAborted();

    return read();
  }),
  staleTime: FRESH_MS,
});
