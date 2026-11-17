import type { QueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';

import { refetchUnlessStreamed } from '@/web/data/event-stream';
import { DASHBOARD_KEY, snapshotKey } from '@/web/data/query-keys';

export const updateDashboard = (client: QueryClient, update: (dashboard: Dashboard) => Dashboard) =>
  client.setQueryData<Dashboard>(DASHBOARD_KEY, (dashboard) => dashboard && update(dashboard));

/** Writes what the backend answered about one conversation into its row, in whichever list. */
export const updateConversation = (
  client: QueryClient,
  key: string,
  update: (item: Ticket) => Ticket,
) =>
  updateDashboard(client, (dashboard) => {
    const each = (items: Ticket[]) => items.map((item) => (item.key === key ? update(item) : item));

    return {
      ...dashboard,
      tickets: each(dashboard.tickets),
      ...(dashboard.chats ? { chats: each(dashboard.chats) } : {}),
    };
  });

type Refresh = {
  /** The conversation the write changed, read again too unless its own stream brings the change. */
  conversation?: string;
  /**
   * The dashboard's stream brings the change, so it's read again only while that stream is down.
   * Left off, it's read at once, for a write the page needs straight away: a new item to open, or a
   * setting kept outside Pi Durable, which the stream would only pick up at its next periodic read.
   */
  streamed?: boolean;
};

/** How every write reads again what it changed. */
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
