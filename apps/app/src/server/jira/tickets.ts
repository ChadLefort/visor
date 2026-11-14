import { ticketKeys } from '@visor/shared/jira-panel';

// What Jira said about a key holds this long; a key that turns up later gets asked again.
const KNOWN_MS = 60 * 60_000;
// A Jira that didn't answer is asked again only after this, so a list of worktrees doesn't wait on
// it once per branch.
const FAILED_MS = 60_000;
const MAX_KNOWN = 1000;

type TicketFinderOptions = {
  /** The project keys Visor links. */
  keys: () => Promise<string[]>;
  /** Whether Jira has the issue, or undefined when there's no Jira to ask. Throws when it fails. */
  exists: (key: string) => Promise<boolean | undefined>;
  now?: () => number;
};

type Known = { found: boolean; until: number };

/**
 * The ticket a branch or pull request title names: the first key from a linked project that Jira
 * has. Without Jira to ask, a key stands; when Jira fails, it doesn't link until Jira answers.
 */
export const createTicketFinder = ({ keys, exists, now = Date.now }: TicketFinderOptions) => {
  const known = new Map<string, Known>();
  const asking = new Map<string, Promise<boolean>>();

  const remember = (key: string, found: boolean, ms: number) => {
    if (known.size >= MAX_KNOWN) known.clear();

    known.set(key, { found, until: now() + ms });

    return found;
  };

  const ask = async (key: string) => {
    try {
      const found = await exists(key);

      return found === undefined ? true : remember(key, found, KNOWN_MS);
    } catch {
      // Jira didn't answer, so the key waits rather than linking a ticket that may not be there.
      return remember(key, false, FAILED_MS);
    } finally {
      asking.delete(key);
    }
  };

  const check = (key: string) => {
    const hit = known.get(key);

    if (hit && now() < hit.until) return Promise.resolve(hit.found);

    const pending = asking.get(key) ?? ask(key);

    asking.set(key, pending);

    return pending;
  };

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
