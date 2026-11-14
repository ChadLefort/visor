import { QueryClient, queryOptions } from '@tanstack/react-query';

import { type Result, resultData } from './types/result';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

/** A read that answers with a `Result` as a query, failing with its error. */
export const resultQuery = <T>(queryKey: readonly unknown[], read: () => Promise<Result<T>>) =>
  queryOptions({ queryKey, queryFn: async () => resultData(await read()) });
