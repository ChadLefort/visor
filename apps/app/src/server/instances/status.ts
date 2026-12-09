import { getLogger } from '@logtape/logtape';
import type { Instance } from '@visor/shared/link/instances';

import { createAwayWatch } from '~/server/cache/away';
import { createPromiseCache } from '~/server/cache/promises';
import { BRIEF_CALL_MS, knock, unreachableReason } from '~/server/link/peer-call';
import type { PeerFetch } from '~/server/link/peer-call';

const logger = getLogger(['visor', 'instances', 'status']);

type InstanceStatus = Record<string, boolean>;

export const FRESH_MS = 15_000;

// Any answer below 500 is the instance itself; a reverse proxy in front of a down instance returns 502 or 504.
const missing = async (url: string, fetcher: PeerFetch) => {
  try {
    const { status } = await knock(fetcher, url, BRIEF_CALL_MS);

    return status < 500 ? undefined : `HTTP ${status}`;
  } catch (error) {
    return unreachableReason(error);
  }
};

export const createInstanceStatus = (
  instances: () => Promise<readonly Instance[]>,
  fetcher: PeerFetch = fetch,
) => {
  const cache = createPromiseCache<undefined, InstanceStatus>({
    ttlMs: FRESH_MS,
    cacheErrors: true,
  });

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

      if (gone) {
        logger.info('Instance {position} is offline: {reason}.', {
          position,
          reason: away.reason(url),
        });
      } else logger.info('Instance {position} is back.', { position });
    },
  });

  const probe = async (url: string) => {
    const reason = await missing(url, fetcher);

    if (reason) away.missed(url, reason);
    else away.answered(url);

    return !reason;
  };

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

  // Only probe listed instances so the server never fetches an arbitrary URL from the client.
  const check = async (url: string) => {
    const online = (await read()).some((instance) => instance.url === url) && (await probe(url));

    if (!online) cache.clear();

    return online;
  };

  return { all, check, close: away.close };
};
