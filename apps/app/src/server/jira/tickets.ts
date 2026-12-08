import { ticketKeys } from '@visor/shared/jira/jira-panel';
import { LRUCache } from 'lru-cache';
import type { Perf } from 'lru-cache';

const KNOWN_MS = 60 * 60_000;
// A Jira that didn't answer is asked again only after this, so a list of worktrees doesn't wait on
// it once per branch.
const FAILED_MS = 60_000;

type TicketFinderOptions = {
  keys: () => Promise<string[]>;
  /** Whether Jira has the issue, or undefined when there's no Jira to ask. Throws when it fails. */
  exists: (key: string) => Promise<boolean | undefined>;
  perf?: Perf;
};

export const createTicketFinder = ({ keys, exists, perf }: TicketFinderOptions) => {
  const known = new LRUCache<string, boolean>({
    max: 1000,
    ttl: KNOWN_MS,
    // oxlint-disable-next-line visor/comments -- lru-cache behavior
    // lru-cache otherwise reuses a clock reading for a millisecond, which a clock passed in skips past.
    ...(perf ? { perf, ttlResolution: 0 } : {}),
    fetchMethod: async (key, _stale, { options }) => {
      try {
        return await exists(key);
      } catch {
        // Jira didn't answer, so the key waits rather than linking a ticket that may not be there.
        options.ttl = FAILED_MS;

        return false;
      }
    },
  });

  const check = async (key: string) => (await known.fetch(key)) ?? true;

  return async (branch: string, title = '') => {
    const projects = await keys();

    if (!projects.length) return undefined;

    const candidates = [
      ...new Set([
        ...ticketKeys(projects, branch, 'branch'),
        ...ticketKeys(projects, title, 'title'),
      ]),
    ];

    for (const key of candidates) {
      // One at a time, so a branch's real key settles it before the title's is asked about.
      if (await check(key)) return key;
    }

    return undefined;
  };
};

export type FindTicket = ReturnType<typeof createTicketFinder>;
