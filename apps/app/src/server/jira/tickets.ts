import { ticketKeys } from '@visor/shared/jira/jira-panel';
import { LRUCache } from 'lru-cache';

const KNOWN_MS = 60 * 60_000;
// A Jira that didn't answer is asked again only after this, so a list of worktrees doesn't wait on
// it once per branch.
const FAILED_MS = 60_000;

type TicketFinderOptions = {
  keys: () => Promise<string[]>;
  /** Whether Jira has the issue, or undefined when there's no Jira to ask. Throws when it fails. */
  exists: (key: string) => Promise<boolean | undefined>;
};

export const createTicketFinder = ({ keys, exists }: TicketFinderOptions) => {
  const remember = () =>
    new LRUCache<string, boolean>({
      max: 1000,
      ttl: KNOWN_MS,
      fetchMethod: async (key, _stale, { options }) => {
        try {
          return await exists(key);
        } catch {
          options.ttl = FAILED_MS;

          return false;
        }
      },
    });

  let known = remember();

  const check = async (key: string) => (await known.fetch(key)) ?? true;

  const find = async (branch: string, title = '') => {
    const projects = await keys();

    if (!projects.length) return undefined;

    const candidates = [
      ...new Set([
        ...ticketKeys(projects, branch, 'branch'),
        ...ticketKeys(projects, title, 'title'),
      ]),
    ];

    for (const key of candidates) {
      if (await check(key)) return key;
    }

    return undefined;
  };

  return Object.assign(find, {
    forget: () => {
      known = remember();
    },
  });
};

export type FindTicket = ReturnType<typeof createTicketFinder>;
