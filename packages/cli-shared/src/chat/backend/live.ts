import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { errorMessage } from '@visor/cli-shared/error-message';
import { ConversationSnapshotSchema } from '@visor/shared/chats/conversation';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { DashboardSchema } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import type { Project } from '@visor/shared/projects/projects';
import { heldSnapshot } from '@visor/shared/streams/held-snapshot';
import { dashboardEventsPath, SSE_EVENTS, VIEW_STREAMS } from '@visor/shared/streams/transport';
import type { Todo } from '@visor/shared/todos/todo-list';
import { useEffect, useState } from 'react';

import { conversationPath } from './actions';
import type { ChatBackend } from './client';

export type Connection = {
  status: 'connecting' | 'connected' | 'reconnecting';
  error?: string;
};

type LiveOptions<T> = {
  publish: (value: T) => void;
  connection: (connection: Connection) => void;
};

const CONNECTED: Connection = { status: 'connected' };

const dropped = (error?: unknown): Connection => ({
  status: 'reconnecting',
  error: error === undefined ? undefined : errorMessage(error),
});

const followConversation = (
  backend: ChatBackend,
  key: string,
  { publish, connection }: LiveOptions<ConversationSnapshot>,
) => {
  const held = heldSnapshot(ConversationSnapshotSchema, 'messages');

  return backend.follow(`${conversationPath(key)}/events`, {
    headers: IMAGE_REFS_HEADERS,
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
    onDrop: (error) => connection(dropped(error)),
  });
};

const followDashboard = (backend: ChatBackend, { publish, connection }: LiveOptions<Dashboard>) =>
  backend.follow(dashboardEventsPath(), {
    onOpen: () => {},
    onEvent: (event, value) => {
      if (event !== VIEW_STREAMS.dashboard.event) return true;

      const dashboard = DashboardSchema.safeParse(value);

      if (!dashboard.success) return false;

      publish(dashboard.data);
      connection(CONNECTED);

      return true;
    },
    onDrop: (error) => connection(dropped(error)),
  });

const conversationKey = (key: string) => ['chat', 'conversation', key] as const;

export const earlierKey = (key: string) => ['chat', 'earlier', key] as const;

export const refreshConversation = async (chats: ChatBackend, client: QueryClient, key: string) => {
  const snapshot = await chats.get(conversationPath(key), ConversationSnapshotSchema);

  client.setQueryData(conversationKey(key), snapshot);
  await client.invalidateQueries({ queryKey: earlierKey(key) });
};

const DASHBOARD_KEY = ['chat', 'dashboard'] as const;

export const useLiveConversation = (key: string) => {
  const { chats } = useApp();
  const client = useQueryClient();
  const [connection, setConnection] = useState<Connection>({ status: 'connecting' });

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
    [chats, client, key],
  );

  return { conversation: data, connection };
};

export const useConversationPart = <T>(key = '', select: (snapshot: ConversationSnapshot) => T) =>
  useQuery<ConversationSnapshot, Error, T>({
    queryKey: conversationKey(key),
    queryFn: skipToken,
    structuralSharing: false,
    select,
  }).data;

export const useDashboardPart = <T>(select: (dashboard: Dashboard) => T) =>
  useQuery<Dashboard, Error, T>({
    queryKey: DASHBOARD_KEY,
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
      followDashboard(chats, {
        publish: (value) => client.setQueryData(DASHBOARD_KEY, value),
        connection: setConnection,
      }),
    [chats, client],
  );

  return { dashboard: data, connection };
};
