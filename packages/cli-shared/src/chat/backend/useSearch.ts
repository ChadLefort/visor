import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useState } from 'react';
import * as z from 'zod/mini';

import { answerQuery } from './useRead';

type SearchOptions<T> = {
  path?: string;
  schema: z.core.$ZodType<T>;
  wait: number;
};

export const useSearch = <T>({ path = '', schema, wait }: SearchOptions<T>) => {
  const { chats } = useApp();
  const [answered, setAnswered] = useState(false);

  const found = useQuery({
    ...answerQuery(chats, { path, schema }),
    queryFn: async ({ signal }) => {
      await Bun.sleep(wait);
      signal.throwIfAborted();

      return chats.get(path, z.unknown(), signal);
    },
    enabled: path !== '',
    placeholderData: answered && path ? keepPreviousData : undefined,
    staleTime: 5000,
    retry: false,
  });

  const answers = path !== '' && found.data !== undefined;

  if (answered !== answers) setAnswered(answers);

  return found;
};

export const useAnsweredTerm = (term: string, isOld: boolean) => {
  const [answered, setAnswered] = useState(term);

  if (!isOld && answered !== term) setAnswered(term);

  return isOld ? answered : term;
};
