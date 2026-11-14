import type { Instance } from '@visor/shared/instances';

import { createPromiseCache, within } from '@/server/cache/promises';

/** Whether each listed instance answers right now, by its URL. */
type InstanceStatus = Record<string, boolean>;

const TIMEOUT_MS = 2500;
const FRESH_MS = 15_000;
/** How long a poll waits on a fresh check before it answers with the last one. */
const ANSWER_MS = 500;

// One that was down takes the whole timeout to say so again, so it isn't waited on.
const waitFor = (last: InstanceStatus) => (Object.values(last).every(Boolean) ? ANSWER_MS : 0);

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
 * serves every caller for a few seconds, so the switcher can ask often. One that's down takes the
 * whole timeout to say so, so a poll that finds the check still going answers with the last one
 * after a moment, or at once if that one found an instance down, and the next poll has the new one.
 */
export const createInstanceStatus = (
  instances: () => Promise<readonly Instance[]>,
  fetcher: typeof fetch = fetch,
) => {
  const cache = createPromiseCache<undefined, InstanceStatus>({
    ttlMs: FRESH_MS,
    cacheErrors: true,
    lastGood: true,
  });

  const all = (refresh = false) => {
    const current = cache.read(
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

    const last = cache.last(undefined);

    // Asking again on purpose waits for the answer.
    return refresh || !last ? current : within(current, waitFor(last.value), last.value);
  };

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
