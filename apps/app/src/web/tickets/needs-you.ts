import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { handoffsOf, listedNeeds, needsNow } from '@visor/shared/needs-you/listed-needs';
import { activeDismissals, dismissedNeed } from '@visor/shared/needs-you/needs-you-dismissals';
import { NEEDS_EVENT, NeedsSchema } from '@visor/shared/needs-you/needs-you-rows';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useEffect } from 'react';

import type { NeedsApp } from '~/server/needs/route';
import { useDashboardPart } from '~/web/data/dashboard';
import { fallbackPolling, openEventStream } from '~/web/data/event-stream';
import { NEEDS_KEY } from '~/web/data/query-keys';
import { useHostPaused } from '~/web/instances/useHostPaused';
import { useLinkedNow } from '~/web/instances/useInstances';
import { useNow } from '~/web/shared/useNow';

import { useLinkedItems } from './linked-items';
import { useDismissNeed } from './need-dismissals';

const API = '/api';
const api = hc<NeedsApp>(API);

const NO_NEEDS: ReturnType<typeof needsNow> = { waiting: [] };

const LOADING_REFRESH_MS = 2000;

type Followed = { count: number; close: () => void };

const following = new WeakMap<QueryClient, Map<string, Followed>>();

const follow = (client: QueryClient, timeZone: string) => {
  const path = `${API}${api.needs.events.$path({ query: { timeZone } })}`;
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
  const timeZone = localTimeZone();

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

/** Everything Needs you shows, for the sidebar, Home and the top bar alike; dismissed rows are in `dismissed`, not `all`. */
export const useNeeds = () => {
  const now = useNow();
  const parts = useDashboardPart((dashboard) => needsNow(dashboard, now)).data;
  const cached = parts ?? NO_NEEDS;
  const remote = useLinkedItems();
  const linkedRead = useLinkedNow();
  const read = useNeedsRead();
  const answer = parts && read.data;
  const all = listedNeeds(answer?.rows ?? [], { here: cached, linked: remote.waiting, now });
  const { dismiss } = useDismissNeed();

  return {
    attentionKeys: new Set(answer ? cached.waiting.map((item) => item.key) : []),
    // A failed read has none to take, so it counts as answered.
    answered: Boolean(answer) || (read.isError && Boolean(parts)),
    handoffs: handoffsOf(all),
    all,
    // No rows isn't all clear while an answer is still coming.
    loading: linkedRead.isLoading || (read.isError ? !parts : !answer || answer.loading),
    dismissed: activeDismissals(cached.dismissals, now).map(dismissedNeed),
    dismiss,
  };
};
