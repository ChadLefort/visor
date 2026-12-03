import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import {
  activeDismissals,
  dismissedNeed,
  undismissedNeeds,
} from '@visor/shared/needs-you/needs-you-dismissals';
import { NEEDS_EVENT, NeedsSchema } from '@visor/shared/needs-you/needs-you-rows';
import type { NeedRow, Needs } from '@visor/shared/needs-you/needs-you-rows';
import { priorityItems } from '@visor/shared/needs-you/priority';
import type { Todo } from '@visor/shared/todos/todo-list';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useEffect } from 'react';

import type { NeedsApp } from '~/server/needs/route';
import { useDashboardPart } from '~/web/data/dashboard';
import { fallbackPolling, openEventStream } from '~/web/data/event-stream';
import { NEEDS_KEY } from '~/web/data/query-keys';
import { useHostPaused } from '~/web/instances/useHostPaused';
import { useLinkedNow } from '~/web/instances/useInstances';
import { browserTimeZone } from '~/web/shared/time-zone';
import { useNow } from '~/web/shared/useNow';
import { isRemote, linkedRowKey } from '~/web/tickets/attention';
import type { AttentionItem } from '~/web/tickets/attention';

import { useLinkedItems } from './linked-items';
import { useDismissNeed } from './need-dismissals';

const api = hc<NeedsApp>('/api');

export type Need =
  | { kind: 'need'; id: string; need: NeedsYouItem }
  | { kind: 'item'; id: string; item: AttentionItem };

export const itemNeed = (item: AttentionItem): Need => ({
  kind: 'item',
  id: isRemote(item) ? linkedRowKey(item) : item.key,
  item,
});

const cachedParts = (dashboard: Dashboard, now: number) => {
  const { waiting } = priorityItems(dashboard, now);

  return { waiting, dismissals: dashboard.needDismissals, todos: dashboard.todos };
};

type Cached = ReturnType<typeof cachedParts>;

const NO_CACHE: Cached = { waiting: [], dismissals: undefined, todos: undefined };

const LOADING_REFRESH_MS = 2000;

type Followed = { count: number; close: () => void };

const following = new WeakMap<QueryClient, Map<string, Followed>>();

const follow = (client: QueryClient, timeZone: string) => {
  const path = `/api/needs/events?${new URLSearchParams({ timeZone })}`;
  const streams = following.get(client) ?? new Map<string, Followed>();

  const stream = streams.get(path) ?? {
    count: 0,
    close: openEventStream({
      path,
      event: NEEDS_EVENT,
      key: [...NEEDS_KEY, timeZone],
      schema: NeedsSchema,
      client,
      // The dashboard's stream already tells the page when the server is away.
      setState: () => {},
    }),
  };

  stream.count += 1;
  streams.set(path, stream);
  following.set(client, streams);

  return () => {
    stream.count -= 1;

    if (stream.count > 0) return;

    stream.close();
    streams.delete(path);
  };
};

const useNeedsRead = () => {
  const client = useQueryClient();
  const paused = useHostPaused();
  const timeZone = browserTimeZone();

  useEffect(() => (paused ? undefined : follow(client, timeZone)), [client, timeZone, paused]);

  return useQuery({
    queryKey: [...NEEDS_KEY, timeZone],
    queryFn: ({ signal }): Promise<Needs> =>
      call(api.needs.$get({ query: { timeZone } }, { init: { signal } })),
    // The server reads the default board for Jira handoffs.
    meta: { settings: ['jiraBoard'] },
    refetchInterval: (query) => {
      const fallback = fallbackPolling.refetchInterval(query);

      return fallback && query.state.data?.loading ? LOADING_REFRESH_MS : fallback;
    },
    refetchOnWindowFocus: fallbackPolling.refetchOnWindowFocus,
  });
};

// A todo on a linked instance isn't among this one's todos.
const openTodo = (todos: Todo[] | undefined) => (need: NeedsYouItem) => {
  if (!todos || need.target.kind !== 'todo' || need.instance) return true;

  const { id } = need.target;

  return todos.some((todo) => todo.id === id && !todo.completedAt);
};

type Remote = ReturnType<typeof useLinkedItems>;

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
    dismissed: activeDismissals(cached.dismissals, now)
      .filter(({ key }) => !stale.includes(key))
      .map((dismissal) => dismissedNeed(dismissal, browserTimeZone())),
    stale,
  };
};

/** Everything Needs you shows, for the sidebar, Home and the top bar alike; dismissed rows are in `dismissed`, not `all`. */
export const useNeeds = () => {
  const now = useNow();
  const parts = useDashboardPart((dashboard) => cachedParts(dashboard, now)).data;
  const cached = parts ?? NO_CACHE;
  const remote = useLinkedItems();
  const linkedRead = useLinkedNow();
  const read = useNeedsRead();
  const answer = parts && read.data;
  const all = (answer?.rows ?? []).flatMap((row) => listedNeed(row, cached, remote, now) ?? []);
  const { dismiss } = useDismissNeed();

  return {
    attentionKeys: new Set(answer ? cached.waiting.map((item) => item.key) : []),
    // A failed read has none to take, so it counts as answered.
    answered: Boolean(answer) || (read.isError && Boolean(parts)),
    handoffs: handoffsOf(all),
    all,
    // No rows isn't all clear while an answer is still coming.
    loading: linkedRead.isLoading || (read.isError ? !parts : !answer || answer.loading),
    ...dismissalsOf(cached, answer, now),
    dismiss,
  };
};
