import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { errorMessage } from '@visor/cli-shared/error-message';
import { API_PATHS, apiPath } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { ConversationSnapshotSchema } from '@visor/shared/chats/conversation';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { conversationsOf, DashboardSchema } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import { NEEDS_EVENT, NeedsSchema } from '@visor/shared/needs-you/needs-you-rows';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';
import type { Project } from '@visor/shared/projects/projects';
import { RequestError } from '@visor/shared/responses';
import { heldSnapshot } from '@visor/shared/streams/held-snapshot';
import { PATCH_GROWTH_HEADERS } from '@visor/shared/streams/snapshot-patch';
import { dashboardEventsPath, SSE_EVENTS, VIEW_STREAMS } from '@visor/shared/streams/transport';
import { localTimeZone } from '@visor/shared/time/time-zone';
import type { Todo } from '@visor/shared/todos/todo-list';
import { useEffect, useState } from 'react';
import * as z from 'zod/mini';

import type { ChatBackend } from './client';
import { conversationKey, DASHBOARD_KEY, earlierKey, NEEDS_KEY } from './query-keys';

export type Connection = {
  status: 'connecting' | 'connected' | 'reconnecting';
  error?: string;
  vmStopped?: boolean;
  gone?: boolean;
};

type LiveOptions<T> = {
  publish: (value: T) => void;
  connection: (connection: Connection) => void;
};

const CONNECTED: Connection = { status: 'connected' };

// oxlint-disable-next-line visor/comments -- a laptop that wakes or changes networks drops every open connection once
// The first drop of a working connection mostly mends at once, so it says nothing until a retry fails too.
const onDrop =
  (connection: LiveOptions<unknown>['connection']) =>
  (error?: unknown, first = false) => {
    const answered = error instanceof RequestError;

    if (first && !answered) return;

    connection({
      status: 'reconnecting',
      error: error === undefined ? undefined : errorMessage(error),
      vmStopped: answered && error.code === 'vm-stopped',
      gone: error instanceof Error && error.cause === 404,
    });
  };

export const followConversation = (
  backend: ChatBackend,
  key: string,
  { publish, connection }: LiveOptions<ConversationSnapshot>,
) => {
  const held = heldSnapshot(ConversationSnapshotSchema, 'messages');

  return backend.follow(apiPath('chatEvents', { key }), {
    headers: { ...IMAGE_REFS_HEADERS, ...PATCH_GROWTH_HEADERS },
    onOpen: held.reset,
    onEvent: (event, value) => {
      if (event !== VIEW_STREAMS.snapshot.event && event !== SSE_EVENTS.patch) return true;

      const change = event === SSE_EVENTS.patch ? held.patch(value) : held.whole(value);

      if (!change) return false;

      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- heldSnapshot checked it against ConversationSnapshotSchema
      publish(change.next as ConversationSnapshot);
      connection(CONNECTED);

      return true;
    },
    onDrop: onDrop(connection),
  });
};

type Followed<T> = { path: string; event: string; schema: z.core.$ZodType<T> };

const followView = <T>(
  backend: ChatBackend,
  { path, event, schema }: Followed<T>,
  { publish, connection }: LiveOptions<T>,
) =>
  backend.follow(path, {
    onOpen: () => {},
    onEvent: (name, value) => {
      if (name !== event) return true;

      const view = z.safeParse(schema, value);

      if (!view.success) return false;

      publish(view.data);
      connection(CONNECTED);

      return true;
    },
    onDrop: onDrop(connection),
  });

export const refreshConversation = async (chats: ChatBackend, client: QueryClient, key: string) => {
  const snapshot = await chats.get(apiPath('chat', { key }), ConversationSnapshotSchema);

  client.setQueryData(conversationKey(key), snapshot);
  await client.invalidateQueries({ queryKey: earlierKey(key) });
};

export const useDashboardPart = <T>(select: (dashboard: Dashboard) => T) =>
  useQuery<Dashboard, Error, T>({
    queryKey: DASHBOARD_KEY,
    queryFn: skipToken,
    structuralSharing: false,
    select,
  }).data;

export const useLiveConversation = (key: string) => {
  const { chats } = useApp();

  const vmState = useDashboardPart(
    (dashboard) => conversationsOf(dashboard).find((ticket) => ticket.key === key)?.vmState,
  );

  const client = useQueryClient();
  const [connection, setConnection] = useState<Connection>({ status: 'connecting' });
  const [attempt, setAttempt] = useState(0);

  const { data } = useQuery<ConversationSnapshot>({
    queryKey: conversationKey(key),
    queryFn: skipToken,
    structuralSharing: false,
  });

  useEffect(
    () =>
      followConversation(chats, key, {
        publish: (value) => client.setQueryData(conversationKey(key), value),
        connection: setConnection,
      }),
    [chats, client, key, attempt, vmState],
  );

  return {
    conversation: data,
    connection,
    reconnect: () => setAttempt((attempts) => attempts + 1),
  };
};

export const useConversationPart = <T>(key = '', select: (snapshot: ConversationSnapshot) => T) =>
  useQuery<ConversationSnapshot, Error, T>({
    queryKey: conversationKey(key),
    queryFn: skipToken,
    structuralSharing: false,
    select,
  }).data;

const NO_PROJECTS: Project[] = [];

export const useProjects = () => useDashboardPart(({ projects }) => projects) ?? NO_PROJECTS;

const NO_TODOS: Todo[] = [];

export const useTodos = () => useDashboardPart(({ todos }) => todos) ?? NO_TODOS;

export const useDashboardCache = () => {
  const client = useQueryClient();

  return {
    read: () => client.getQueryData<Dashboard>(DASHBOARD_KEY),
    update: (change: (dashboard: Dashboard) => Dashboard) =>
      client.setQueryData<Dashboard>(DASHBOARD_KEY, (dashboard) => dashboard && change(dashboard)),
  };
};

const DASHBOARD_VIEW = {
  path: dashboardEventsPath(),
  event: VIEW_STREAMS.dashboard.event,
  schema: DashboardSchema,
};

export const useLiveDashboard = () => {
  const { chats } = useApp();
  const client = useQueryClient();
  const [connection, setConnection] = useState<Connection>({ status: 'connecting' });

  const { data } = useQuery<Dashboard>({
    queryKey: DASHBOARD_KEY,
    queryFn: skipToken,
    structuralSharing: false,
  });

  useEffect(
    () =>
      followView(chats, DASHBOARD_VIEW, {
        publish: (value) => client.setQueryData(DASHBOARD_KEY, value),
        connection: setConnection,
      }),
    [chats, client],
  );

  return { dashboard: data, connection };
};

export const useLiveNeeds = () => {
  const { chats } = useApp();
  const client = useQueryClient();

  const { data } = useQuery<Needs>({ queryKey: NEEDS_KEY, queryFn: skipToken });

  useEffect(
    () =>
      followView(
        chats,
        {
          path: withQuery(API_PATHS.needsEvents, { timeZone: localTimeZone() }),
          event: NEEDS_EVENT,
          schema: NeedsSchema,
        },
        { publish: (value) => client.setQueryData(NEEDS_KEY, value), connection: () => {} },
      ),
    [chats, client],
  );

  return data;
};
