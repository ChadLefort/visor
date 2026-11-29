import { QueryClient, queryOptions } from '@tanstack/react-query';

import { resultData } from './types/result';
import type { Result } from './types/result';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

export const resultQuery = <T>(queryKey: readonly unknown[], read: () => Promise<Result<T>>) =>
  queryOptions({ queryKey, queryFn: async () => resultData(await read()) });
