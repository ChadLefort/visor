import { skipToken, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type * as z from 'zod/mini';

type ReadOptions<T> = {
  name: string;
  path: string;
  schema: z.core.$ZodType<T>;
  wanted: boolean;
};

export const useRead = <T>({ name, path, schema, wanted }: ReadOptions<T>) => {
  const { chats } = useApp();

  return useQuery({
    queryKey: ['chat', name, path],
    queryFn: wanted ? ({ signal }) => chats.get(path, schema, signal) : skipToken,
    staleTime: 60_000,
    retry: false,
  }).data;
};
