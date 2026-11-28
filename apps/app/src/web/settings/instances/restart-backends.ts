import { type QueryClient, queryOptions } from '@tanstack/react-query';
import { BackendStatusSchema, LinkedBackendsSchema } from '@visor/shared/link';
import { ApiError, errorText, request } from '@visor/ui/api';

import { waitForNewBoot } from '~/web/shared/reconnect';

type Progress = (url: string, message: string) => void;

/** One linked backend's status, under the linked backends' key so their list refreshes with it. */
const backendOptions = (url: string) =>
  queryOptions({
    queryKey: ['link', 'backends', url],
    queryFn: async () =>
      (
        await request(`/api/link/backends?url=${encodeURIComponent(url)}`, LinkedBackendsSchema, {
          signal: AbortSignal.timeout(12_000),
        })
      ).find((item) => item.url === url)?.backend ?? null,
    retry: false,
  });

const restartOne = async (client: QueryClient, url: string, progress: Progress) => {
  progress(url, 'Checking');

  const before = await client.fetchQuery(backendOptions(url)).catch(() => undefined);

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
    await request('/api/link/restart', BackendStatusSchema, {
      method: 'POST',
      body: JSON.stringify({ url, bootId: before.bootId }),
      signal: AbortSignal.timeout(12_000),
    });
  } catch (error) {
    // A disconnected response may have accepted the command. Never send it twice.
    if (error instanceof ApiError) throw error;
  }

  progress(url, 'Reconnecting');
  await waitForNewBoot(
    () => client.fetchQuery({ ...backendOptions(url), staleTime: 0 }),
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
