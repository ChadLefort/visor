import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import type { NeedsYouItem } from '@visor/shared/needs-you';
import {
  activeDismissals,
  dismissKey,
  muteKey,
  undismissedNeeds,
} from '@visor/shared/needs-you-dismissals';
import type { NeedRow, Needs } from '@visor/shared/needs-you-rows';
import { priorityItems } from '@visor/shared/priority';
import type { Todo } from '@visor/shared/todo-list';
import { sidebarLayout } from '@visor/shared/views';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useEffect } from 'react';

import type { NeedsApp } from '@/server/needs/route';
import { useDashboardPart } from '@/web/data/dashboard';
import { useLinkedNow } from '@/web/instances/useInstances';
import { browserTimeZone } from '@/web/shared/time-zone';
import { useNow } from '@/web/shared/useNow';
import { type AttentionItem, linkedRowKey } from '@/web/tickets/attention';

import { useLinkedItems } from './linked-items';
import { useDismissNeed } from './need-dismissals';

const api = hc<NeedsApp>('/api');

/** One row of Needs you: an agent's conversation here or on a linked instance, or anything else. */
export type Need =
  | { kind: 'need'; id: string; need: NeedsYouItem }
  | { kind: 'item'; id: string; item: AttentionItem };

type CalendarParts = Pick<Dashboard, 'upcoming' | 'todos' | 'sidebar'>;

/** What starting events and due todos are read from, for reminders. */
export const calendarNeedsInput = ({ upcoming, todos, sidebar }: CalendarParts, now: number) => ({
  sources: upcoming,
  todos,
  now,
  timeZone: browserTimeZone(),
  off: sidebarLayout(sidebar).off,
});

/**
 * What Needs you on the server reads from the dashboard, so the rows are read again when any of it
 * changes and not for every token of a reply.
 */
const needsRevision = (dashboard: Dashboard, now: number) => ({
  // Only which conversations wait: a handoff their rows already show leaves it to them.
  waiting: priorityItems(dashboard, now)
    .waiting.map(({ key }) => key)
    .sort(),
  dismissals: dashboard.needDismissals,
  upcoming: dashboard.upcoming,
  todos: dashboard.todos,
  off: dashboard.sidebar?.off,
  fallbacks: dashboard.modelAvailability?.fallbacks,
  servers: dashboard.servers,
  jira: Boolean(dashboard.jira.panel),
});

// What the rows are checked against until the server's next answer, so a snooze, archive or
// dismissal shows at once.
const cachedParts = (dashboard: Dashboard, now: number) => {
  const { waiting, working } = priorityItems(dashboard, now);

  return { waiting, working, dismissals: dashboard.needDismissals, todos: dashboard.todos };
};

type Cached = ReturnType<typeof cachedParts>;

const NO_CACHE: Cached = { waiting: [], working: [], dismissals: undefined, todos: undefined };

// Time-based rows, like an event starting, come and go with the clock.
const REFRESH_MS = 30_000;
// While the server still waits on a source, as just after it starts, it's asked again soon.
const LOADING_REFRESH_MS = 2_000;

// The rows answers have listed, by each dismissal that would hide one, so a dismissal undone here
// brings its row back before the server's next answer. Only the newest are kept.
const seen = new Map<string, NeedsYouItem>();
const SEEN_MAX = 500;

const remember = (needs: Needs) => {
  for (const { source } of needs.rows) {
    if (source.kind !== 'need') continue;

    for (const key of [dismissKey(source.need), muteKey(source.need)]) {
      seen.delete(key);
      seen.set(key, source.need);
    }
  }

  for (const key of [...seen.keys()].slice(0, Math.max(0, seen.size - SEEN_MAX))) seen.delete(key);

  return needs;
};

// The revision each client last asked for, so the sidebar, Home and the top bar ask once between
// them when it changes.
const askedFor = new WeakMap<QueryClient, string>();

// Asks again when what the rows are made from changes. The key stays the same, so the last answer
// stays up meanwhile, and after a read that failed.
const useAskOnChange = (client: QueryClient, timeZone: string, revision?: string) => {
  useEffect(() => {
    if (revision === undefined || askedFor.get(client) === revision) return;

    const first = !askedFor.has(client);

    askedFor.set(client, revision);

    // The first answer is the query's own first read.
    if (!first) void client.refetchQueries({ queryKey: ['needs', timeZone], exact: true });
  }, [client, timeZone, revision]);
};

const useNeedsRead = (now: number, linked: readonly string[]) => {
  const client = useQueryClient();
  const part = useDashboardPart((dashboard) => needsRevision(dashboard, now)).data;
  const revision = part && JSON.stringify({ ...part, linked });
  const timeZone = browserTimeZone();

  useAskOnChange(client, timeZone, revision);

  return useQuery({
    queryKey: ['needs', timeZone],
    queryFn: async ({ signal }): Promise<Needs> =>
      remember(await call(api.needs.$get({ query: { timeZone } }, { init: { signal } }))),
    // The server reads the default board for Jira handoffs.
    meta: { settings: ['jiraBoard'] },
    enabled: revision !== undefined,
    refetchInterval: (query) => (query.state.data?.loading ? LOADING_REFRESH_MS : REFRESH_MS),
  });
};

// A todo done or deleted here leaves its row before the server says so. One on a linked instance
// isn't among this one's todos.
const openTodo = (todos: Todo[] | undefined) => (need: NeedsYouItem) => {
  if (!todos || need.target.kind !== 'todo' || need.instance) return true;

  const { id } = need.target;

  return todos.some((todo) => todo.id === id && !todo.completedAt);
};

type Remote = ReturnType<typeof useLinkedItems>;

/**
 * A need as this page has it now, or undefined once it's gone: dismissed or a todo done here,
 * before the server's next answer says so. Conversations here and on linked instances come from
 * this page's own reads of them, so they follow every change at once.
 */
const listedNeed = ({ source, id }: NeedRow, cached: Cached, now: number): Need | undefined => {
  if (source.kind !== 'need') return undefined;

  const [need] = undismissedNeeds([source.need], cached.dismissals, now).filter(
    openTodo(cached.todos),
  );

  return need && { kind: 'need', id, need };
};

const timely = ({ kind }: NeedsYouItem) => kind === 'event' || kind === 'todo';

// What the server's answer left out for a dismissal this page has since undone, where it's seen it.
const restoredNeeds = (needs: Needs | undefined, cached: Cached, now: number) => {
  const kept = new Set((cached.dismissals ?? []).map(({ key }) => key));

  const items = (needs?.dismissed ?? []).flatMap(({ key }) => {
    const need = kept.has(key) ? undefined : seen.get(key);

    return need ? [need] : [];
  });

  return undismissedNeeds(items, cached.dismissals, now)
    .filter(openTodo(cached.todos))
    .map((need): Need => ({ kind: 'need', id: need.id, need }));
};

const isTimely = (need: Need) => need.kind === 'need' && timely(need.need);

/**
 * Needs you as this page has it now, in the sidebar's order: what's starting or due, this
 * instance's agents, linked instances' agents, then the rest. The agents are the cached dashboard's
 * and the linked instances' latest, by the server's own rule, so a snooze, archive, new question or
 * change on a linked instance shows at once.
 */
const listedNeeds = (needs: Needs | undefined, cached: Cached, remote: Remote, now: number) => {
  const handoffs = [
    ...restoredNeeds(needs, cached, now),
    ...(needs?.rows ?? []).flatMap((row) => listedNeed(row, cached, now) ?? []),
  ];

  return [
    ...handoffs.filter(isTimely),
    ...cached.waiting.map((item): Need => ({ kind: 'item', id: item.key, item })),
    ...remote.waiting.map((item): Need => ({ kind: 'item', id: linkedRowKey(item), item })),
    ...handoffs.filter((need) => !isTimely(need)),
  ];
};

const handoffsOf = (all: Need[]) =>
  all.flatMap((need) => (need.kind === 'need' ? [need.need] : []));

// Dismissals still hiding something, as this page has them, less those the server found stale.
const dismissalsOf = (cached: Cached, needs: Needs | undefined, now: number) => {
  const stale = (needs?.stale ?? []).filter((key) =>
    (cached.dismissals ?? []).some((dismissal) => dismissal.key === key),
  );

  return {
    dismissed: activeDismissals(cached.dismissals, now).filter(({ key }) => !stale.includes(key)),
    stale,
  };
};

/**
 * Everything Needs you shows, for the sidebar and Home alike, as `GET /api/needs` lists it: what's
 * starting or due, this backend's and linked instances' agents by what they need, then the rest.
 * It's read again when what it's made from changes in the dashboard, and every minute for what comes
 * with the clock. Until then each row is checked against the cached dashboard, so a snooze, archive
 * or dismissal shows at once. The sidebar, Home and the top bar all count `all`, so they always
 * agree. Rows the owner dismissed are left out of all of them and listed in `dismissed`.
 */
export const useNeeds = () => {
  const now = useNow();
  const cached = useDashboardPart((dashboard) => cachedParts(dashboard, now)).data ?? NO_CACHE;
  const remote = useLinkedItems();
  const linkedRead = useLinkedNow();
  const read = useNeedsRead(now, remote.waiting.map(linkedRowKey));
  const all = listedNeeds(read.data, cached, remote, now);
  const priority = { waiting: cached.waiting, working: cached.working };
  const { dismiss } = useDismissNeed();

  return {
    priority,
    remote,
    attentionKeys: new Set(priority.waiting.map((item) => item.key)),
    handoffs: handoffsOf(all),
    all,
    // Until an answer comes, and while the server or linked instances are still read, no rows isn't
    // all clear. A read that failed has nothing coming, so it's settled with what there is.
    loading: linkedRead.isLoading || (read.isError ? false : !read.data || read.data.loading),
    ...dismissalsOf(cached, read.data, now),
    dismiss,
  };
};
