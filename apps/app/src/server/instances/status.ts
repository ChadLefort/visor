import type { Instance } from '@visor/shared/instances';

import { createPromiseCache } from '@/server/cache/promises';

/** Whether each listed instance answers right now, by its URL. */
type InstanceStatus = Record<string, boolean>;

const TIMEOUT_MS = 2500;
const FRESH_MS = 15_000;

// Any answer below 500 is the instance itself; a proxy in front of one that's down says 502 or 504.
const answers = async (url: string, fetcher: typeof fetch) => {
  try {
    const response = await fetcher(`${url}/`, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    return response.status < 500;
  } catch {
    // A failed probe marks the instance offline without trusting the address.

    return false;
  }
};

/**
 * Checks the other instances from the server, since a page may only reach its own. One check
 * serves every caller for a few seconds, so the switcher can ask often.
 */
export const createInstanceStatus = (
  instances: () => Promise<readonly Instance[]>,
  fetcher: typeof fetch = fetch,
) => {
  const cache = createPromiseCache<undefined, InstanceStatus>({
    ttlMs: FRESH_MS,
    cacheErrors: true,
  });

  const all = (refresh = false) =>
    cache.read(
      undefined,
      () =>
        instances().then(async (list) =>
          Object.fromEntries(
            await Promise.all(
              list.map(async ({ url }) => [url, await answers(url, fetcher)] as const),
            ),
          ),
        ),
      refresh,
    );

  // Right before switching, one listed instance is asked again, so one that just went down isn't
  // opened. Only listed ones, so the server never fetches an address a page made up.
  const check = async (url: string) => {
    const listed = (await instances()).some((instance) => instance.url === url);
    const online = listed && (await answers(url, fetcher));

    if (!online) cache.clear();

    return online;
  };

  return { all, check };
};
