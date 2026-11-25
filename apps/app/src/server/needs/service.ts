import { TimeZoneSchema } from '@visor/shared/crons';
import type { Dashboard } from '@visor/shared/dashboard';
import type { GithubPulls } from '@visor/shared/github';
import type { JiraBoard, JiraIssue } from '@visor/shared/jira-panel';
import type { LinkedNeedsNow, SharedNeeds } from '@visor/shared/linked-needs';
import { type Needs, needsRevision } from '@visor/shared/needs-you-rows';
import type { Todo } from '@visor/shared/todo-list';
import type { Message } from '@visor/shared/types';
import { sidebarLayout, viewById, viewShown } from '@visor/shared/views';

import { createPromiseCache, within } from '@/server/cache/promises';
import { BRIEF_CALL_MS } from '@/server/link/peer-call';

import { createAnswerCache } from './answers';
import {
  needDismissals,
  type NeedEntry,
  needRow,
  needRows,
  sharedNeeds,
  unlistedDismissedTodos,
} from './rows';

/** What Needs you reads, each the app's own. */
export type NeedsDependencies = {
  dashboard: () => Promise<Dashboard>;
  linked: () => Promise<LinkedNeedsNow>;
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
  /** This instance's address while it's linked. */
  self: () => string | undefined;
  now?: () => number;
  /** How long a request waits on a read before answering with the last one, or as loading. */
  waitMs?: number;
};

// As often as the web's own reads of them refresh, since each is a gh process or a Jira search.
const PULLS_FRESH = 30_000;
const ISSUES_FRESH = 60_000;
// As often as the web asks what linked instances have on, so a stream left open asks them no more.
const LINKED_FRESH = 15_000;
const WAIT_MS = 2_000;
// The time a linked instance gives this one to say what it has on now, less room for the trip.
const SHARE_MS = BRIEF_CALL_MS - 1_500;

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
  // A read whose source keeps its own short cache waits for it once this one has expired, rather
  // than answering with the last, which after a quiet spell could be hours old.
  { alwaysWait = false } = {},
) => {
  const cache = createPromiseCache<undefined, T>({ ttlMs, lastGood: true, cacheErrors: true, now });
  let forgotten = false;
  let confirming: Promise<T> | undefined;

  const read = async (wait = waitMs): Promise<Read<T>> => {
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
      last === undefined || alwaysWait ? wait : 0,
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
  pulls: () => Promise<Read<GithubPulls>>;
  issues: () => Promise<Read<JiraIssue[]>>;
};

// Each has answered, with every source its own rows come from.
const peersAnswered = (peers: Read<LinkedNeedsNow>) =>
  peers.value !== undefined && peers.value.every((entry) => !entry.error && entry.complete);

// What Needs you reads beside the dashboard and linked instances: the default board, and GitHub and
// Jira only where the rail offers their views.
const readSources = async (dependencies: NeedsDependencies, reads: Reads, dashboard: Dashboard) => {
  const views = {
    off: sidebarLayout(dashboard.sidebar).off,
    gh: dependencies.gh(),
    jira: Boolean(dashboard.jira.panel),
  };

  const gh = viewShown(viewById('github'), views);
  const jira = viewShown(viewById('jira'), views);

  const [prs, tickets, board] = await Promise.all([
    gh ? reads.pulls() : NOT_OFFERED,
    jira ? reads.issues() : NOT_OFFERED,
    dependencies.board(),
  ]);

  return {
    prs,
    tickets,
    jira,
    board,
    loaded: (!gh || prs.value !== undefined) && (!jira || tickets.value !== undefined),
  };
};

const sharedBy = (linked: LinkedNeedsNow) =>
  linked.flatMap(({ instance, needs = [] }) => needs.map((need) => ({ ...need, instance })));

const hidingBy = (linked: LinkedNeedsNow) => linked.flatMap(({ hiding = [] }) => hiding);

type SharedRead<T> = ReturnType<typeof sharedRead<T>>;

type OwnReads = { pulls: SharedRead<GithubPulls>; issues: SharedRead<JiraIssue[]> };

// This instance's own handoffs, reminders and alerts, without its conversations, which linked
// instances already hear about, and whether every source they come from has answered. Linked
// instances are left out, so two instances asking each other never wait on each other, and GitHub
// and Jira answer with their last read.
const ownRows = async (
  dependencies: NeedsDependencies,
  { pulls, issues }: OwnReads,
  now: number,
): Promise<SharedNeeds> => {
  const dashboard = await dependencies.dashboard();

  const { prs, tickets, jira, board, loaded } = await readSources(
    dependencies,
    { pulls: () => pulls.read(0), issues: () => issues.read(0) },
    dashboard,
  );

  const shared = sharedNeeds({
    dashboard,
    clock: { now, timeZone: dependencies.timeZone() },
    pulls: prs.value,
    jira,
    issues: tickets.value,
    board,
  });

  return { ...shared, complete: loaded && dashboard.upcoming?.reading !== true };
};

// Undefined when they can't be read in time, so the instance asking still hears what this one has
// on now.
const sharedRows = (dependencies: NeedsDependencies, reads: OwnReads, now: number) =>
  within(
    ownRows(dependencies, reads, now).catch(() => undefined),
    SHARE_MS,
    undefined,
  );

/** Needs you for any client, read from the server's own sources. */
export const createNeeds = (dependencies: NeedsDependencies) => {
  const now = dependencies.now ?? Date.now;
  const timing = { now, waitMs: dependencies.waitMs ?? WAIT_MS };
  const linked = sharedRead(dependencies.linked, LINKED_FRESH, timing, { alwaysWait: true });
  const pulls = sharedRead(dependencies.pulls, PULLS_FRESH, timing);
  const issues = sharedRead(dependencies.issues, ISSUES_FRESH, timing);

  const reads = { pulls: pulls.read, issues: issues.read };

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

      const [peers, { prs, tickets, jira, board, ...read }] = await Promise.all([
        linked.read(),
        readSources(dependencies, reads, dashboard),
      ]);

      const loaded = read.loaded && peersAnswered(peers);

      const input = {
        dashboard,
        clock,
        linked: peers.value ?? [],
        pulls: prs.value,
        jira,
        issues: tickets.value,
        board,
        shared: sharedBy(peers.value ?? []),
        hiding: hidingBy(peers.value ?? []),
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
        ...needDismissals({
          ...input,
          loaded,
          self: dependencies.self(),
          ...(todos ? { todos } : {}),
        }),
        loading:
          peers.loading || prs.loading || tickets.loading || dashboard.upcoming?.reading === true,
        revision: needsRevision(dashboard, input.linked, clock.now),
      };
    },
    /** This instance's own rows for its linked instances: none it has from them, after its own dismissals. */
    shared: () => sharedRows(dependencies, { pulls, issues }, now()),
    /** Reads GitHub's or Jira's rows again on the next request, after Visor wrote to it. */
    forget: (source: 'pulls' | 'issues') => {
      (source === 'pulls' ? pulls : issues).forget();
    },
  };
};

export type NeedsService = ReturnType<typeof createNeeds>;
