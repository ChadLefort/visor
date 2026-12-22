import { queryOptions } from '@tanstack/react-query';
import { resultData } from '@visor/cli-shared/result';
import type { Result } from '@visor/cli-shared/result';

const SETTLES_MS = 200;
const FRESH_MS = 30_000;

type ItemQueryOptions<T> = {
  key: readonly unknown[];
  read: () => Promise<Result<T>>;
  passing?: boolean;
};

export const itemQuery = <T>({ key, read, passing = false }: ItemQueryOptions<T>) =>
  queryOptions({
    queryKey: key,
    queryFn: async ({ signal }) => {
      // oxlint-disable-next-line visor/comments -- each read starts a gh or jira process
      // Moving down a list lights one item after another, so only the one you stop on is read.
      if (passing) await Bun.sleep(SETTLES_MS);

      signal.throwIfAborted();

      return resultData(await read());
    },
    staleTime: FRESH_MS,
  });
