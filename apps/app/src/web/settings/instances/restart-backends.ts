import { type QueryClient, QueryObserver, queryOptions } from '@tanstack/react-query';
import { type BackendStatus, BackendStatusSchema, LinkedBackendsSchema } from '@visor/shared/link';
import { ApiError, errorText, request } from '@visor/ui/api';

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

const RECONNECT_MS = 90_000;

// Reads the backend every second and a half until it answers from a new boot. A read that fails
// is the restart in progress; the last failure goes in the message if it never comes back.
const reconnect = (client: QueryClient, url: string, before: BackendStatus, progress: Progress) =>
  new Promise<void>((resolve, reject) => {
    progress(url, 'Reconnecting');

    const observer = new QueryObserver(client, {
      ...backendOptions(url),
      staleTime: 0,
      refetchInterval: 1500,
      // The deadline runs on while the window's hidden, so the reads must too.
      refetchIntervalInBackground: true,
    });

    const finish = (error?: Error) => {
      clearTimeout(deadline);
      unsubscribe();

      if (error) reject(error);
      else resolve();
    };

    const deadline = setTimeout(() => {
      const last = observer.getCurrentResult().error;

      finish(
        new Error(
          `Did not reconnect within 90 seconds. Check the backend on that device.${last ? ` Last read: ${errorText(last)}` : ''}`,
        ),
      );
    }, RECONNECT_MS);

    const unsubscribe = observer.subscribe(({ data: backend }) => {
      if (backend?.error) finish(new Error(backend.error));
      else if (backend && backend.bootId !== before.bootId && !backend.restarting) {
        progress(url, 'Connected');
        finish();
      }
    });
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

  await reconnect(client, url, before, progress);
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
