import { getLogger } from '@logtape/logtape';
import type { Instance } from '@visor/shared/instances';

import { createAwayWatch } from '@/server/cache/away';
import { createPromiseCache } from '@/server/cache/promises';
import { BRIEF_CALL_MS, knock, type PeerFetch, unreachableReason } from '@/server/link/peer-call';

const logger = getLogger(['visor', 'instances', 'status']);

/** Whether each listed instance answers right now, by its URL. */
type InstanceStatus = Record<string, boolean>;

const FRESH_MS = 15_000;

// Why it doesn't answer, or nothing when it does. Any answer below 500 is the instance itself; a
// proxy in front of one that's down says 502 or 504.
const missing = async (url: string, fetcher: PeerFetch) => {
  try {
    const { status } = await knock(fetcher, url, BRIEF_CALL_MS);

    return status < 500 ? undefined : `HTTP ${status}`;
  } catch (error) {
    // A failed probe marks the instance offline without trusting the address.

    return unreachableReason(error);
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
  fetcher: PeerFetch = fetch,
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

    const online = !(await missing(url, fetcher));

    if (online) cache.clear();

    return online;
  };

  const away = createAwayWatch({
    ask: recheck,
    changed: (url, gone) => {
      const position = listed.findIndex((instance) => instance.url === url) + 1;

      if (gone)
        logger.info('Instance {position} is offline: {reason}.', {
          position,
          reason: away.reason(url),
        });
      else logger.info('Instance {position} is back.', { position });
    },
  });

  const probe = async (url: string) => {
    const reason = await missing(url, fetcher);

    if (reason) away.missed(url, reason);
    else away.answered(url);

    return !reason;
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
