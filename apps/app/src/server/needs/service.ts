import { getLogger } from '@logtape/logtape';
import type { CalendarInfo } from '@visor/shared/calendar/calendar-sources';
import type { Message } from '@visor/shared/chats/transcript';
import { TimeZoneSchema } from '@visor/shared/crons/crons';
import type { GithubPulls } from '@visor/shared/github/github';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { JiraBoard, JiraIssue } from '@visor/shared/jira/jira-panel';
import { sidebarLayout, viewById, viewShown } from '@visor/shared/navigation/views';
import { needsRevision } from '@visor/shared/needs-you/needs-you-rows';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';
import type { Todo } from '@visor/shared/todos/todo-list';

import { createPromiseCache, within } from '~/server/cache/promises';
import { BRIEF_CALL_MS } from '~/server/link/peer-call';

import { createAnswerCache } from './answers';
import type { LinkedNeedsNow, SharedNeeds } from './linked-needs';
import {
  needDismissals,
  needRow,
  needRows,
  sharedBy,
  sharedNeeds,
  unlistedDismissedTodos,
} from './rows';
import type { NeedEntry } from './rows';

export type NeedsDependencies = {
  dashboard: () => Promise<Dashboard>;
  linked: () => Promise<LinkedNeedsNow>;
  pulls: () => Promise<GithubPulls>;
  issues: () => Promise<JiraIssue[]>;
  board: () => Promise<JiraBoard>;
  gh: () => boolean;
  todos: (ids: string[]) => Promise<Pick<Todo, 'id'>[]>;
  calendars: () => Promise<CalendarInfo[]>;
  messages: (key: string) => Promise<readonly Message[]>;
  timeZone: () => string;
  self: () => string | undefined;
  prune: (keys: string[]) => Promise<unknown>;
  changed?: () => void;
  now?: () => number;
  waitMs?: number;
};

// As often as the web's own reads of them refresh, since each is a gh process or a Jira search.
const PULLS_FRESH = 30_000;
const ISSUES_FRESH = 60_000;
const WAIT_MS = 2000;
// The time a linked instance gives this one to say what it has on now, less room for the trip.
const SHARE_MS = BRIEF_CALL_MS - 1500;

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
  { alwaysWait = false, landed }: { alwaysWait?: boolean; landed?: () => void } = {},
) => {
  const cache = createPromiseCache<undefined, T>({ ttlMs, lastGood: true, cacheErrors: true, now });
  let forgotten = false;
  let confirming: Promise<T> | undefined;

  const loading = async () => {
    const value = await load();

    landed?.();

    return value;
  };

  const read = async (wait = waitMs): Promise<Read<T>> => {
    const reading = cache.read(undefined, loading, forgotten);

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
    forget: (last: 'keep' | 'clear') => {
      if (last === 'clear') {
        cache.clear();
        confirming = undefined;
      }

      forgotten = true;
    },
  };
};

const logger = getLogger(['visor', 'needs']);

const pruneStale = (prune: NeedsDependencies['prune']) => {
  const going = new Set<string>();

  return (stale: string[]) => {
    const fresh = stale.filter((key) => !going.has(key));

    if (!fresh.length) return;

    for (const key of fresh) going.add(key);

    void prune(fresh)
      .catch((error: unknown) => {
        logger.warn('Stale Needs you dismissals could not be removed: {error}', { error });
      })
      .finally(() => {
        for (const key of fresh) going.delete(key);
      });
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

const peersAnswered = (peers: Read<LinkedNeedsNow>) =>
  peers.value !== undefined && peers.value.every((entry) => !entry.error && entry.complete);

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

const sharedRows = (dependencies: NeedsDependencies, reads: OwnReads, now: number) =>
  within(
    ownRows(dependencies, reads, now).catch((error: unknown) => {
      logger.warning('Couldn’t read the Needs you rows to share: {error}', { error });

      return undefined;
    }),
    SHARE_MS,
    undefined,
  );

export const createNeeds = (dependencies: NeedsDependencies) => {
  const now = dependencies.now ?? Date.now;
  const timing = { now, waitMs: dependencies.waitMs ?? WAIT_MS };
  const landed = { landed: dependencies.changed };
  const linked = sharedRead(dependencies.linked, 0, timing, { alwaysWait: true });
  const pulls = sharedRead(dependencies.pulls, PULLS_FRESH, timing, landed);
  const issues = sharedRead(dependencies.issues, ISSUES_FRESH, timing, landed);

  const reads = { pulls: pulls.read, issues: issues.read };

  const answers = createAnswerCache(dependencies.messages);
  const prune = pruneStale(dependencies.prune);

  const offered = async (sources: NeedEntry[]) => {
    const asking = sources.flatMap((source) =>
      source.kind === 'item' && source.item.question ? [source.item] : [],
    );

    const read = await Promise.all(asking.map((ticket) => answers(ticket)));

    return new Map(asking.map((ticket, index) => [ticket.key, read[index] ?? []]));
  };

  return {
    read: async (timeZone?: string): Promise<Needs> => {
      const dashboard = await dependencies.dashboard();
      const clock = { now: now(), timeZone: zoneOr(timeZone, dependencies.timeZone) };

      const [peers, { prs, tickets, jira, board, ...read }, calendars] = await Promise.all([
        linked.read(),
        readSources(dependencies, reads, dashboard),
        within(
          dependencies.calendars().catch(() => []),
          timing.waitMs,
          [],
        ),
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

      const { dismissed, stale } = needDismissals({
        ...input,
        loaded,
        self: dependencies.self(),
        ...(todos ? { todos } : {}),
      });

      prune(stale);

      return {
        rows: sources.map((source) =>
          needRow(
            source,
            source.kind === 'item' ? (byKey.get(source.item.key) ?? []) : [],
            clock,
            calendars,
          ),
        ),
        dismissed,
        loading:
          peers.loading || prs.loading || tickets.loading || dashboard.upcoming?.reading === true,
        revision: needsRevision(dashboard, input.linked, clock.now),
      };
    },
    work: (dashboard: Dashboard) => readSources(dependencies, reads, dashboard),
    shared: () => sharedRows(dependencies, { pulls, issues }, now()),
    forget: (source: 'pulls' | 'issues', last: 'keep' | 'clear' = 'keep') => {
      (source === 'pulls' ? pulls : issues).forget(last);
      dependencies.changed?.();
    },
  };
};

export type NeedsService = ReturnType<typeof createNeeds>;
