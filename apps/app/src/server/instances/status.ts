import { getLogger } from '@logtape/logtape';
import type { Instance } from '@visor/shared/instances';

import { createAwayWatch } from '@/server/cache/away';
import { createPromiseCache } from '@/server/cache/promises';

const logger = getLogger(['visor', 'instances', 'status']);

/** Whether each listed instance answers right now, by its URL. */
type InstanceStatus = Record<string, boolean>;

const TIMEOUT_MS = 2500;
const FRESH_MS = 15_000;
/** How long one that didn't answer waits before it's checked again, whether anyone polls or not. */
export const AWAY_MS = 30_000;

/** Fetches one address; the caller may add what it trusts. */
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

// Any answer below 500 is the instance itself; a proxy in front of one that's down says 502 or 504.
const answers = async (url: string, fetcher: Fetcher) => {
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
 * serves every caller for a few seconds, so the switcher can ask often. One that didn't answer is
 * offline without being waited on again, and is checked on its own every so often until it's back,
 * whether anyone polls or not; the owner asking again, or switching to it, checks it at once.
 */
export const createInstanceStatus = (
  instances: () => Promise<readonly Instance[]>,
  fetcher: Fetcher = fetch,
) => {
  const cache = createPromiseCache<undefined, InstanceStatus>({
    ttlMs: FRESH_MS,
    cacheErrors: true,
  });

  // The list as last read, which the log names an instance by its place in.
  let listed: readonly Instance[] = [];

  const read = async () => {
    listed = await instances();

    return listed;
  };

  // Checked again on its own: one that's back is shown by the next poll, not after the cache.
  const recheck = async (url: string) => {
    if (!(await read()).some((instance) => instance.url === url)) return undefined;

    const online = await answers(url, fetcher);

    if (online) cache.clear();

    return online;
  };

  const away = createAwayWatch({
    retryMs: AWAY_MS,
    ask: recheck,
    changed: (url, gone) => {
      logger.info('Instance {position} is {state}.', {
        position: listed.findIndex((instance) => instance.url === url) + 1,
        state: gone ? 'offline' : 'back',
      });
    },
  });

  const probe = async (url: string) => {
    const online = await answers(url, fetcher);

    if (online) away.answered(url);
    else away.missed(url, 'offline');

    return online;
  };

  // Every listed one is asked when the owner asks again; otherwise one that's away isn't.
  const all = (refresh = false) =>
    cache.read(
      undefined,
      async () =>
        Object.fromEntries(
          await Promise.all(
            (await read()).map(
              async ({ url }) =>
                [url, !refresh && away.reason(url) ? false : await probe(url)] as const,
            ),
          ),
        ),
      refresh,
    );

  // Right before switching, one listed instance is asked again, so one that just went down isn't
  // opened. Only listed ones, so the server never fetches an address a page made up.
  const check = async (url: string) => {
    const online = (await read()).some((instance) => instance.url === url) && (await probe(url));

    if (!online) cache.clear();

    return online;
  };

  return { all, check, close: away.close };
};
