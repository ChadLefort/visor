import type { QueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';

import { refetchUnlessStreamed } from '~/web/data/event-stream';
import { DASHBOARD_KEY, snapshotKey } from '~/web/data/query-keys';

export const updateDashboard = (client: QueryClient, update: (dashboard: Dashboard) => Dashboard) =>
  client.setQueryData<Dashboard>(DASHBOARD_KEY, (dashboard) => dashboard && update(dashboard));

export const withConversations = (
  dashboard: Dashboard,
  update: (item: Ticket) => Ticket,
): Dashboard => ({
  ...dashboard,
  tickets: dashboard.tickets.map(update),
  ...(dashboard.chats ? { chats: dashboard.chats.map(update) } : {}),
});

export const withConversation = (
  dashboard: Dashboard,
  key: string,
  update: (item: Ticket) => Ticket,
) => withConversations(dashboard, (item) => (item.key === key ? update(item) : item));

export const updateConversation = (
  client: QueryClient,
  key: string,
  update: (item: Ticket) => Ticket,
) => updateDashboard(client, (dashboard) => withConversation(dashboard, key, update));

type Refresh = {
  conversation?: string;
  /**
   * The dashboard's stream brings the change, so it's read again only while that stream is down.
   * Left off, it's read at once, for a write the page needs straight away: a new item to open, or a
   * setting kept outside Pi Durable, which the stream would only pick up at its next periodic read.
   */
  streamed?: boolean;
};

export const refreshDashboard = async (
  client: QueryClient,
  { conversation, streamed = false }: Refresh = {},
) => {
  await Promise.all([
    streamed
      ? refetchUnlessStreamed(client, DASHBOARD_KEY)
      : client.invalidateQueries({ queryKey: DASHBOARD_KEY }),
    conversation && refetchUnlessStreamed(client, snapshotKey(conversation)),
  ]);
};
