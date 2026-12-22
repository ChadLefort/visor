import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import * as z from 'zod/mini';

import { answerQuery } from './useRead';

type SearchOptions<T> = {
  path?: string;
  schema: z.core.$ZodType<T>;
  wait: number;
};

export const useSearch = <T>({ path = '', schema, wait }: SearchOptions<T>) => {
  const { chats } = useApp();

  return useQuery({
    ...answerQuery(chats, { path, schema }),
    queryFn: async ({ signal }) => {
      await Bun.sleep(wait);
      signal.throwIfAborted();

      return chats.get(path, z.unknown(), signal);
    },
    enabled: path !== '',
    placeholderData: keepPreviousData,
    staleTime: 5000,
    retry: false,
  });
};
