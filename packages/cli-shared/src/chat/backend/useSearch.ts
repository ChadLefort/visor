import { keepPreviousData, skipToken, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type * as z from 'zod/mini';

type SearchOptions<T> = {
  path?: string;
  schema: z.core.$ZodType<T>;
  wait: number;
};

export const useSearch = <T>({ path, schema, wait }: SearchOptions<T>) => {
  const { chats } = useApp();

  return useQuery({
    queryKey: ['chat', 'search', path],
    queryFn: path
      ? async ({ signal }) => {
          await Bun.sleep(wait);
          signal.throwIfAborted();

          return chats.get(path, schema, signal);
        }
      : skipToken,
    placeholderData: keepPreviousData,
    staleTime: 5000,
    retry: false,
  });
};
