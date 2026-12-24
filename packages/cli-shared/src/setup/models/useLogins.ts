import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { answerQuery } from '@visor/cli-shared/chat/backend/useRead';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { MODEL_LOGIN_POLL_MS, ModelLoginStatusSchema } from '@visor/shared/setup/setup';
import type { LoginMethod, ModelProvider } from '@visor/shared/setup/setup';
import { useEffect, useEffectEvent } from 'react';
import * as z from 'zod/mini';

import { useReadAgain } from '../flow/settings';

export const useLogins = () =>
  useQuery({
    ...answerQuery(useApp().chats, {
      path: API_PATHS.setupModels,
      schema: ModelLoginStatusSchema,
    }),
    retry: false,
  });

// oxlint-disable-next-line visor/comments -- how TanStack Query treats a terminal
// A sign-in moves on in the browser, and the server has no event for it. TanStack Query's own
// refetchInterval never runs in a terminal: without a window it takes itself for a server.
export const useWatchLogin = (waiting: boolean) => {
  const readAgain = useReadAgain();
  const check = useEffectEvent(() => void readAgain(API_PATHS.setupModels));

  useEffect(() => {
    if (!waiting) return;

    const timer = setInterval(() => check(), MODEL_LOGIN_POLL_MS);

    return () => clearInterval(timer);
  }, [waiting]);
};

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
