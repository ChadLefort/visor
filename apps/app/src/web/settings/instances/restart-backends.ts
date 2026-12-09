import { queryOptions } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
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
          link.backends.$get({ query: { url } }, { init: { signal: AbortSignal.timeout(12_000) } }),
        )
      ).find((item) => item.url === url)?.backend ?? null,
    retry: false,
  });

const restartOne = async (client: QueryClient, url: string, progress: Progress) => {
  progress(url, 'Checking');

  const before = await client.query(backendOptions(url)).catch(() => undefined);

  if (!before?.available) {
    progress(url, before ? 'Skipped: restart unavailable' : 'Skipped: not reachable');

    return;
  }

  if (before.restarting) {
    progress(url, 'Skipped: already restarting');

    return;
  }

  progress(url, 'Restarting');

  try {
    await call(
      link.restart.$post(
        { json: { url, bootId: before.bootId } },
        { init: { signal: AbortSignal.timeout(12_000) } },
      ),
    );
  } catch (error) {
    // A disconnected response may have accepted the command. Never send it twice.
    if (error instanceof ApiError) throw error;
  }

  progress(url, 'Reconnecting');
  await waitForNewBoot(
    () => client.query({ ...backendOptions(url), staleTime: 0 }),
    before.bootId,
    {
      withinMs: 90_000,
      timeout: 'Did not reconnect within 90 seconds. Check the backend on that device.',
    },
  );
  progress(url, 'Connected');
};

export const restartLinkedBackends = async (
  client: QueryClient,
  urls: string[],
  self: string,
  progress: Progress,
) => {
  const ordered = [...new Set(urls)].sort((a, b) => Number(a === self) - Number(b === self));

  for (const url of ordered) {
    try {
      await restartOne(client, url, progress);
    } catch (error) {
      progress(url, `Restart failed: ${errorText(error)}`);
    }
  }
};
