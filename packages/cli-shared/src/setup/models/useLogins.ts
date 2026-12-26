import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { answerQuery } from '@visor/cli-shared/chat/backend/useRead';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { signsItselfIn } from '@visor/shared/setup/provider-copy';
import { MODEL_LOGIN_POLL_MS, ModelLoginStatusSchema } from '@visor/shared/setup/setup';
import type { LoginMethod, ModelProvider } from '@visor/shared/setup/setup';
import * as z from 'zod/mini';

import { useReadAgain } from '../flow/settings';

export const useLogins = () =>
  useQuery({
    ...answerQuery(useApp().chats, {
      path: API_PATHS.setupModels,
      schema: ModelLoginStatusSchema,
    }),
    retry: false,
    refetchInterval: ({ state }) =>
      z.safeParse(ModelLoginStatusSchema, state.data).data?.login?.status === 'waiting'
        ? MODEL_LOGIN_POLL_MS
        : false,
  });

export const useStartLogin = () => {
  const { chats } = useApp();
  const readAgain = useReadAgain();

  return async (provider: ModelProvider, method?: LoginMethod) => {
    await chats.post(
      API_PATHS.startModelLogin,
      { provider: provider.id, method: method ?? (provider.signIn ? 'oauth' : 'api_key') },
      z.unknown(),
    );
    await readAgain(API_PATHS.setupModels);
  };
};

export const useCheckClaudeCode = () => {
  const { refetch } = useLogins();
  const readAgain = useReadAgain();

  return async () => {
    const { data } = await refetch({ throwOnError: true });

    await readAgain(API_PATHS.availableModels, API_PATHS.chatAgent);

    return data?.providers.some((each) => each.configured && signsItselfIn(each)) ?? false;
  };
};
