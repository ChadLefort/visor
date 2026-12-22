import { skipToken, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type * as z from 'zod/mini';

type ReadOptions<T> = {
  name: string;
  path: string;
  schema: z.core.$ZodType<T>;
  wanted: boolean;
};

export const readKey = (name: string) => ['chat', name] as const;

export const useReadQuery = <T>({ name, path, schema, wanted }: ReadOptions<T>) => {
  const { chats } = useApp();

  return useQuery({
    queryKey: [...readKey(name), path],
    queryFn: wanted ? ({ signal }) => chats.get(path, schema, signal) : skipToken,
    staleTime: 60_000,
    retry: false,
  });
};

export const useRead = <T>(options: ReadOptions<T>) => useReadQuery(options).data;
