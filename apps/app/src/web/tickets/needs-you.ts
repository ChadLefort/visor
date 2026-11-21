import { keepPreviousData, useQuery } from '@tanstack/react-query';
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

import type { NeedsApp } from '@/server/needs/route';
import { useDashboardPart } from '@/web/data/dashboard';
import { browserTimeZone } from '@/web/shared/time-zone';
import { useNow } from '@/web/shared/useNow';
import { type AttentionItem, isRemote, linkedRowKey } from '@/web/tickets/attention';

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
const REFRESH_MS = 60_000;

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

const useNeedsRead = (now: number, linked: readonly string[]) => {
  const revision = useDashboardPart((dashboard) => needsRevision(dashboard, now)).data;
  const timeZone = browserTimeZone();

  return useQuery({
    queryKey: ['needs', timeZone, revision, linked],
    queryFn: async ({ signal }): Promise<Needs> =>
      remember(await call(api.needs.$get({ query: { timeZone } }, { init: { signal } }))),
    // The server reads the default board for Jira handoffs.
    meta: { settings: ['jiraBoard'] },
    enabled: revision !== undefined,
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  });
};

// A todo done or deleted here leaves its row before the server says so.
const openTodo = (todos: Todo[] | undefined) => (need: NeedsYouItem) => {
  if (!todos || need.target.kind !== 'todo') return true;

  const { id } = need.target;

  return todos.some((todo) => todo.id === id && !todo.completedAt);
};

type Remote = ReturnType<typeof useLinkedItems>;

/**
 * A row as this page has it now, or undefined once it's gone: a linked conversation this page has
 * seen leave the linked instance's waiting list, or a need dismissed or a todo done here, before the
 * server's next answer says so. This instance's conversations come from the cached dashboard.
 */
const listedNeed = (
  row: NeedRow,
  cached: Cached,
  remote: Remote,
  now: number,
): Need | undefined => {
  const { source, id } = row;

  if (source.kind === 'item') return undefined;

  if (source.kind === 'linked') {
    const key = linkedRowKey(source.item);
    const gone = [...remote.working, ...remote.snoozed].some((item) => linkedRowKey(item) === key);

    return gone ? undefined : { kind: 'item', id, item: source.item };
  }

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
 * instance's agents, linked instances' agents, then the rest. This instance's agents are the cached
 * dashboard's, by the server's own rule, so a snooze, archive or new question shows at once.
 */
const listedNeeds = (needs: Needs | undefined, cached: Cached, remote: Remote, now: number) => {
  const listed = [
    ...restoredNeeds(needs, cached, now),
    ...(needs?.rows ?? []).flatMap((row) => listedNeed(row, cached, remote, now) ?? []),
  ];

  const handoffs = listed.filter((need) => need.kind === 'need');

  return [
    ...handoffs.filter(isTimely),
    ...cached.waiting.map((item): Need => ({ kind: 'item', id: item.key, item })),
    ...listed.filter((need) => need.kind === 'item'),
    ...handoffs.filter((need) => !isTimely(need)),
  ];
};

const remoteWaiting = (all: Need[]) =>
  all.flatMap((need) => (need.kind === 'item' && isRemote(need.item) ? [need.item] : []));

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
  const linked = useLinkedItems();
  const read = useNeedsRead(now, linked.waiting.map(linkedRowKey));
  const all = listedNeeds(read.data, cached, linked, now);
  const priority = { waiting: cached.waiting, working: cached.working };
  const { dismiss } = useDismissNeed();

  return {
    priority,
    remote: { ...linked, waiting: remoteWaiting(all) },
    attentionKeys: new Set(priority.waiting.map((item) => item.key)),
    handoffs: handoffsOf(all),
    all,
    // Until an answer comes, and while the server waits on a source, no rows isn't all clear.
    loading: !read.data || read.data.loading,
    ...dismissalsOf(cached, read.data, now),
    dismiss,
  };
};
