import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { REX_EVENTS, RexStatusEventSchema } from '@visor/shared/rex/rex';
import type { RexSessions, RexStatus } from '@visor/shared/rex/rex';
import { call } from '@visor/ui/api';
import { useEffect } from 'react';
import * as z from 'zod/mini';

import { keepOpen } from '~/web/data/event-stream';

import { rex, REX_EVENTS_PATH } from '../api';

const SESSIONS_KEY = ['rex', 'sessions'] as const;

const statusesChanged = (
  read: RexSessions,
  statuses: ReadonlyMap<string, RexStatus>,
): RexSessions => ({
  ...read,
  sessions: read.sessions.map((session) => ({
    ...session,
    windows: session.windows.map((window) => ({
      ...window,
      panes: window.panes.map((pane) => ({
        ...pane,
        status: statuses.get(pane.id) ?? pane.status,
      })),
    })),
  })),
});

// oxlint-disable-next-line visor/comments -- a list read that began before a status event answers with the status it replaced
const sinceRead = new Map<string, RexStatus>();

export const rexSessionsOptions = queryOptions({
  queryKey: SESSIONS_KEY,
  queryFn: async (): Promise<RexSessions> => {
    sinceRead.clear();

    return statusesChanged(await call(rex.sessions.$get()), sinceRead);
  },
  staleTime: Infinity,
});

export const rexSessionsIn = (client: QueryClient) =>
  client.getQueryData(rexSessionsOptions.queryKey);

export const readRexSessions = async (client: QueryClient) => {
  await client.cancelQueries({ queryKey: SESSIONS_KEY });

  return client.query({ ...rexSessionsOptions, staleTime: 0 });
};

// oxlint-disable-next-line visor/comments -- Rex sends its changes in bursts, so one read more covers all that came during a read
const rereading = (client: QueryClient) => {
  let running = false;
  let again = false;

  const read = async () => {
    running = true;

    do {
      again = client.isFetching({ queryKey: SESSIONS_KEY }) > 0;
      await client.refetchQueries({ queryKey: SESSIONS_KEY }, { cancelRefetch: false });
    } while (again);

    running = false;
  };

  return () => {
    if (running) again = true;
    else void read();
  };
};

const follow = (client: QueryClient) => {
  const reread = rereading(client);

  const changed = (event: Event) => {
    if (!(event instanceof MessageEvent) || typeof event.data !== 'string') return;

    const read = z.safeParse(RexStatusEventSchema, JSON.parse(event.data));

    if (!read.success) return;

    const { block, status } = read.data;

    sinceRead.set(block, status);
    client.setQueryData(
      rexSessionsOptions.queryKey,
      (sessions) => sessions && statusesChanged(sessions, new Map([[block, status]])),
    );
  };

  return keepOpen(
    REX_EVENTS_PATH,
    [
      [REX_EVENTS.status, changed],
      [REX_EVENTS.sessions, reread],
    ],
    { onOpen: reread },
  );
};

let followers = 0;
let stop = () => {};

export const useRexSessions = () => {
  const client = useQueryClient();

  useEffect(() => {
    if (followers === 0) stop = follow(client);

    followers += 1;

    return () => {
      followers -= 1;

      if (followers === 0) stop();
    };
  }, [client]);

  return useQuery(rexSessionsOptions);
};

export const rexWindowAt = (
  sessions: RexSessions | undefined,
  at: { session: string; window: string },
) => {
  const session = sessions?.sessions.find(({ id }) => id === at.session);
  const index = session?.windows.findIndex(({ id }) => id === at.window) ?? -1;
  const window = session?.windows[index];

  return session && window?.panes.length ? { session, window, number: index + 1 } : undefined;
};
