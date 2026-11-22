import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import type { NeedsYouItem } from '@visor/shared/needs-you';
import { activeDismissals, undismissedNeeds } from '@visor/shared/needs-you-dismissals';
import { type NeedRow, type Needs, needsRevision } from '@visor/shared/needs-you-rows';
import { priorityItems } from '@visor/shared/priority';
import type { Todo } from '@visor/shared/todo-list';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useEffect, useRef } from 'react';

import type { NeedsApp } from '@/server/needs/route';
import { useDashboardPart } from '@/web/data/dashboard';
import { NEEDS_KEY } from '@/web/data/query-keys';
import { useLinkedNow } from '@/web/instances/useInstances';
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

/** A conversation here or on a linked instance as a row, keyed as Needs you keys it. */
export const itemNeed = (item: AttentionItem): Need => ({
  kind: 'item',
  id: isRemote(item) ? linkedRowKey(item) : item.key,
  item,
});

// What the rows are checked against until the server's next answer, so a snooze, archive or
// dismissal shows at once.
const cachedParts = (dashboard: Dashboard, now: number) => {
  const { waiting } = priorityItems(dashboard, now);

  return { waiting, dismissals: dashboard.needDismissals, todos: dashboard.todos };
};

type Cached = ReturnType<typeof cachedParts>;

const NO_CACHE: Cached = { waiting: [], dismissals: undefined, todos: undefined };

// Time-based rows, like an event starting, come and go with the clock.
const REFRESH_MS = 30_000;
// While the server still waits on a source, as just after it starts, it's asked again soon.
const LOADING_REFRESH_MS = 2_000;

/**
 * Asks again when this page's dashboard moves past the revision the last answer was made from, as
 * soon as there is an answer to compare. A read already on its way is joined, so the sidebar, Home
 * and the top bar ask once between them, and asked once more if it still answers for what came
 * before. A revision the server never reaches, as when it reads a linked instance this page can't,
 * isn't chased further.
 */
const useAskOnChange = (
  timeZone: string,
  revision: string | undefined,
  answered: { revision?: string; at: number },
) => {
  const client = useQueryClient();
  const last = useRef(revision);
  const owed = useRef<{ revision: string; asks: number }>(undefined);

  useEffect(() => {
    // The first revision is what the query's own first read is for.
    if (revision !== last.current && last.current !== undefined && revision !== undefined)
      owed.current = { revision, asks: 0 };

    last.current = revision;

    const debt = owed.current;

    if (!debt || debt.revision !== revision || answered.revision === undefined) return;

    if (answered.revision === revision || debt.asks >= 2) return;

    debt.asks += 1;
    void client.refetchQueries(
      { queryKey: [...NEEDS_KEY, timeZone], exact: true },
      { cancelRefetch: false },
    );
  }, [client, timeZone, revision, answered.revision, answered.at]);
};

const useNeedsRead = (now: number) => {
  const linked = useLinkedNow();
  const timeZone = browserTimeZone();

  const revision = useDashboardPart((dashboard) =>
    needsRevision(dashboard, linked.isError ? [] : (linked.data ?? []), now),
  ).data;

  const read = useQuery({
    queryKey: [...NEEDS_KEY, timeZone],
    queryFn: ({ signal }): Promise<Needs> =>
      call(api.needs.$get({ query: { timeZone } }, { init: { signal } })),
    // The server reads the default board for Jira handoffs.
    meta: { settings: ['jiraBoard'] },
    enabled: revision !== undefined,
    refetchInterval: (query) => (query.state.data?.loading ? LOADING_REFRESH_MS : REFRESH_MS),
  });

  useAskOnChange(timeZone, revision, { revision: read.data?.revision, at: read.dataUpdatedAt });

  return read;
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
 * A row as this page has it now, or undefined once it's gone before the server's next answer says
 * so: a conversation snoozed, archived or answered, here or on a linked instance, a dismissal, or a
 * todo done here. A conversation shows as this page last read it.
 */
const listedNeed = (
  { source, id }: NeedRow,
  cached: Cached,
  remote: Remote,
  now: number,
): Need | undefined => {
  if (source.kind === 'item') {
    const item = cached.waiting.find(({ key }) => key === source.item.key);

    return item && { kind: 'item', id, item };
  }

  if (source.kind === 'linked') {
    const item = remote.waiting.find((each) => linkedRowKey(each) === id);

    return item && { kind: 'item', id, item };
  }

  const [need] = undismissedNeeds([source.need], cached.dismissals, now).filter(
    openTodo(cached.todos),
  );

  return need && { kind: 'need', id, need };
};

export const handoffsOf = (all: Need[]) =>
  all.flatMap((need) => (need.kind === 'need' ? [need.need] : []));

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
 * Everything Needs you shows, for the sidebar and Home alike, in the order `GET /api/needs` lists
 * it. It's read again when what it's made from changes in the dashboard, and every half minute for
 * what comes with the clock. Until then each row is checked against the cached dashboard, so a
 * snooze, archive or dismissal shows at once. The sidebar, Home and the top bar all count `all`, so
 * they always agree. Rows the owner dismissed are left out of all of them and listed in `dismissed`.
 */
export const useNeeds = () => {
  const now = useNow();
  const cached = useDashboardPart((dashboard) => cachedParts(dashboard, now)).data ?? NO_CACHE;
  const remote = useLinkedItems();
  const linkedRead = useLinkedNow();
  const read = useNeedsRead(now);
  const all = (read.data?.rows ?? []).flatMap((row) => listedNeed(row, cached, remote, now) ?? []);
  const { dismiss } = useDismissNeed();

  return {
    // Needs you lists nothing until its first answer, so until then every list keeps its chats.
    attentionKeys: new Set(read.data ? cached.waiting.map((item) => item.key) : []),
    handoffs: handoffsOf(all),
    all,
    // Until an answer comes, and while the server or linked instances are still read, no rows isn't
    // all clear. A read that failed has nothing coming, so it's settled with what there is.
    loading: linkedRead.isLoading || (read.isError ? false : !read.data || read.data.loading),
    ...dismissalsOf(cached, read.data, now),
    dismiss,
  };
};
