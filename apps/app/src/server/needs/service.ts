import { TimeZoneSchema } from '@visor/shared/crons';
import type { Dashboard } from '@visor/shared/dashboard';
import type { GithubPulls } from '@visor/shared/github';
import type { JiraBoard, JiraIssue } from '@visor/shared/jira-panel';
import type { LinkedNow } from '@visor/shared/link';
import type { Needs } from '@visor/shared/needs-you-rows';
import type { Todo } from '@visor/shared/todo-list';
import type { Message } from '@visor/shared/types';
import { sidebarLayout, viewById, viewShown } from '@visor/shared/views';

import { createPromiseCache, within } from '@/server/cache/promises';
import { createAnswerCache } from '@/server/frame/answers';

import { needDismissals, type NeedEntry, needRow, needRows, unlistedDismissedTodos } from './rows';

/** What Needs you reads, each the app's own. */
export type NeedsDependencies = {
  dashboard: () => Promise<Dashboard>;
  linked: () => Promise<LinkedNow>;
  /** The GitHub view's read of the owner's pull requests and review requests. */
  pulls: () => Promise<GithubPulls>;
  /** The Jira view's read of the default board's issues. */
  issues: () => Promise<JiraIssue[]>;
  /** The default board, from Settings. */
  board: () => Promise<JiraBoard>;
  /** Whether gh is installed, which the GitHub view needs. */
  gh: () => boolean;
  /** The todos with these ids, done ones included. */
  todos: (ids: string[]) => Promise<Pick<Todo, 'id'>[]>;
  messages: (key: string) => Promise<readonly Message[]>;
  /** The server's time zone, for a client that doesn't say its own. */
  timeZone: () => string;
  now?: () => number;
  /** How long a request waits on a read before answering with the last one, or as loading. */
  waitMs?: number;
};

// As often as the web's own reads of them refresh, since each is a gh process or a Jira search.
const PULLS_FRESH = 30_000;
const ISSUES_FRESH = 60_000;
const WAIT_MS = 2_000;

type Read<T> = { value?: T; loading: boolean };

const NOT_OFFERED: Read<never> = { loading: false };

/**
 * A read every request shares, kept for `ttlMs`, failures too, so a dashboard change doesn't ask
 * again. A request with a last answer gets it at once while the read goes on; one without waits a
 * little, then answers as loading. A failed read leaves its rows out without holding up the rest.
 * After `forget`, as when Visor wrote to GitHub or Jira, nothing read before stands in: requests
 * wait for the read again, and answer as loading with the last one until it lands.
 */
const sharedRead = <T>(
  load: () => Promise<T>,
  ttlMs: number,
  { now, waitMs }: { now: () => number; waitMs: number },
  // A read whose source keeps its own short cache waits for it every time, rather than answering
  // with the last one, which with no cache of its own here could be hours old.
  { alwaysWait = false } = {},
) => {
  const cache = createPromiseCache<undefined, T>({ ttlMs, lastGood: true, cacheErrors: true, now });
  let forgotten = false;
  let confirming: Promise<T> | undefined;

  const read = async (): Promise<Read<T>> => {
    const reading = cache.read(undefined, load, forgotten);

    if (forgotten) {
      forgotten = false;
      confirming = reading;

      const settled = () => {
        if (confirming === reading) confirming = undefined;
      };

      void reading.then(settled, settled);
    }

    const last = confirming ? undefined : cache.last(undefined)?.value;

    const answer = await within<{ value: T } | { failed: boolean } | undefined>(
      reading.then(
        (value) => ({ value }),
        () => ({ failed: true }),
      ),
      last === undefined || alwaysWait ? waitMs : 0,
      undefined,
    );

    if (answer && 'value' in answer) return { value: answer.value, loading: false };

    const fallback = cache.last(undefined)?.value;

    return { value: fallback, loading: !answer && (fallback === undefined || Boolean(confirming)) };
  };

  return {
    read,
    forget: () => {
      forgotten = true;
    },
  };
};

const zoneOr = (timeZone: string | undefined, fallback: () => string) =>
  timeZone && TimeZoneSchema.safeParse(timeZone).success ? timeZone : fallback();

const lookUp = (todos: NeedsDependencies['todos'], ids: string[]) =>
  ids.length ? todos(ids).catch(() => undefined) : Promise.resolve([]);

type Reads = {
  linked: () => Promise<Read<LinkedNow>>;
  pulls: () => Promise<Read<GithubPulls>>;
  issues: () => Promise<Read<JiraIssue[]>>;
};

// What Needs you is made from: the dashboard's own parts, then linked instances, and GitHub and
// Jira only where the rail offers their views.
const readInput = async (dependencies: NeedsDependencies, reads: Reads, dashboard: Dashboard) => {
  const views = {
    off: sidebarLayout(dashboard.sidebar).off,
    gh: dependencies.gh(),
    jira: Boolean(dashboard.jira.panel),
  };

  const gh = viewShown(viewById('github'), views);
  const jira = viewShown(viewById('jira'), views);

  const [peers, prs, tickets, board] = await Promise.all([
    reads.linked(),
    gh ? reads.pulls() : NOT_OFFERED,
    jira ? reads.issues() : NOT_OFFERED,
    dependencies.board(),
  ]);

  return {
    peers,
    prs,
    tickets,
    jira,
    board,
    loaded: (!gh || prs.value !== undefined) && (!jira || tickets.value !== undefined),
  };
};

/** Needs you for any client, read from the server's own sources. */
export const createNeeds = (dependencies: NeedsDependencies) => {
  const now = dependencies.now ?? Date.now;
  const timing = { now, waitMs: dependencies.waitMs ?? WAIT_MS };
  const linked = sharedRead(dependencies.linked, 0, timing, { alwaysWait: true });
  const pulls = sharedRead(dependencies.pulls, PULLS_FRESH, timing);
  const issues = sharedRead(dependencies.issues, ISSUES_FRESH, timing);
  const reads = { linked: linked.read, pulls: pulls.read, issues: issues.read };
  const answers = createAnswerCache(dependencies.messages);

  const offered = async (sources: NeedEntry[]) => {
    const asking = sources.flatMap((source) =>
      source.kind === 'item' && source.item.question ? [source.item] : [],
    );

    const read = await Promise.all(asking.map((ticket) => answers(ticket)));

    return new Map(asking.map((ticket, index) => [ticket.key, read[index] ?? []]));
  };

  return {
    /** Needs you in the client's time zone, or the server's when it names none or no real one. */
    read: async (timeZone?: string): Promise<Needs> => {
      const dashboard = await dependencies.dashboard();
      const clock = { now: now(), timeZone: zoneOr(timeZone, dependencies.timeZone) };

      const { peers, prs, tickets, jira, board, loaded } = await readInput(
        dependencies,
        reads,
        dashboard,
      );

      const input = {
        dashboard,
        clock,
        linked: peers.value ?? [],
        pulls: prs.value,
        jira,
        issues: tickets.value,
        board,
      };

      const sources = needRows(input);

      const [byKey, todos] = await Promise.all([
        offered(sources),
        loaded ? lookUp(dependencies.todos, unlistedDismissedTodos(dashboard)) : undefined,
      ]);

      return {
        rows: sources.map((source) =>
          needRow(source, source.kind === 'item' ? (byKey.get(source.item.key) ?? []) : [], clock),
        ),
        ...needDismissals({ ...input, loaded, ...(todos ? { todos } : {}) }),
        loading:
          peers.loading || prs.loading || tickets.loading || dashboard.upcoming?.reading === true,
      };
    },
    /** Reads GitHub's or Jira's rows again on the next request, after Visor wrote to it. */
    forget: (source: 'pulls' | 'issues') => {
      (source === 'pulls' ? pulls : issues).forget();
    },
  };
};

export type NeedsService = ReturnType<typeof createNeeds>;
