import { queryOptions, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import * as z from 'zod/mini';

import { readAnswer } from './client';
import type { ChatBackend } from './client';
import { answerKey } from './query-keys';

export const FRESH_MS = 60_000;

type Answer<T> = { path: string; schema: z.core.$ZodType<T> };

export const answerQuery = <T>(chats: ChatBackend, { path, schema }: Answer<T>) =>
  queryOptions({
    queryKey: answerKey(path),
    queryFn: ({ signal }) => chats.get(path, z.unknown(), signal),
    select: (answer) => readAnswer(schema, answer),
  });

type ReadOptions<T> = Answer<T> & { wanted?: boolean };

export const useReadQuery = <T>({ path, schema, wanted = true }: ReadOptions<T>) =>
  useQuery({
    ...answerQuery(useApp().chats, { path, schema }),
    enabled: wanted,
    staleTime: FRESH_MS,
    retry: false,
  });

export const useRead = <T>(options: ReadOptions<T>) => useReadQuery(options).data;
