import { queryOptions } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import {
  BACKEND_RESTART,
  BACKEND_RESTART_WORDS as WORDS,
  restartOrder,
  restartSkip,
} from '@visor/shared/link/backend-restart';
import { ApiError, call, errorText } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { LinkApp } from '~/server/link/route';
import { waitForNewBoot } from '~/web/settings/reconnect';

import { BACKENDS_KEY } from './link-keys';

const link = hc<LinkApp>('/api').link;

type Progress = (url: string, message: string) => void;

const backendOptions = (url: string) =>
  queryOptions({
    queryKey: [...BACKENDS_KEY, url],
    queryFn: async () =>
      (
        await call(
          link.backends.$get(
            { query: { url } },
            { init: { signal: AbortSignal.timeout(BACKEND_RESTART.requestMs) } },
          ),
        )
      ).find((item) => item.url === url)?.backend ?? null,
    retry: false,
  });

const restartOne = async (client: QueryClient, url: string, progress: Progress) => {
  progress(url, WORDS.checking);

  const before = await client.query(backendOptions(url)).catch(() => undefined);
  const skip = restartSkip(before);

  if (skip || !before) {
    progress(url, skip ?? WORDS.skippedUnreachable);

    return;
  }

  progress(url, WORDS.restarting);

  try {
    await call(
      link.restart.$post(
        { json: { url, bootId: before.bootId } },
        { init: { signal: AbortSignal.timeout(BACKEND_RESTART.requestMs) } },
      ),
    );
  } catch (error) {
    // A disconnected response may have accepted the command. Never send it twice.
    if (error instanceof ApiError) throw error;
  }

  progress(url, WORDS.reconnecting);
  await waitForNewBoot(
    () => client.query({ ...backendOptions(url), staleTime: 0 }),
    before.bootId,
    { withinMs: BACKEND_RESTART.reconnectWithinMs, timeout: WORDS.timeout },
  );
  progress(url, WORDS.connected);
};

export const restartLinkedBackends = async (
  client: QueryClient,
  urls: string[],
  self: string,
  progress: Progress,
) => {
  for (const url of restartOrder(urls, self)) {
    try {
      await restartOne(client, url, progress);
    } catch (error) {
      progress(url, `${WORDS.failedPrefix}${errorText(error)}`);
    }
  }
};
