import { chatLinkBody, ChatLinkChangeSchema, relinked } from '@visor/shared/chats/chat-links';
import type { ChatLinkChange } from '@visor/shared/chats/chat-links';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import { parsePullUrl } from '@visor/shared/github/github';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { call } from '@visor/ui/api';

import { conversation, keyed } from '~/web/data/conversations';
import { DASHBOARD_KEY, snapshotKey } from '~/web/data/query-keys';
import { refreshDashboard, withConversation } from '~/web/data/update-dashboard';
import { confirmInto, useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

const changeName = (change: ChatLinkChange) => {
  if (change.kind === 'ticket') return change.key;

  const pull = parsePullUrl(change.url);

  return pull ? `${pull.repo}#${pull.number}` : change.url;
};

export const useChatLinkChanges = (ticket: Ticket) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: ['chat-links', ticket.key],
    schema: ChatLinkChangeSchema,
    send: (change: ChatLinkChange) =>
      call(conversation.links.$post({ ...keyed(ticket.key), json: chatLinkBody(change) })),
    confirm: (client, change) =>
      Promise.all([
        confirmInto<Dashboard>(client, DASHBOARD_KEY, (dashboard) =>
          withConversation(dashboard, ticket.key, (item) => relinked(item, change)),
        ),
        confirmInto<ConversationSnapshot>(client, snapshotKey(ticket.key), (snapshot) => ({
          ...snapshot,
          ticket: relinked(snapshot.ticket, change),
        })),
      ]),
    failed: (change) =>
      change.set ? `link ${changeName(change)}` : `remove the link to ${changeName(change)}`,
    retry: true,
    refresh: (client) => refreshDashboard(client, { conversation: ticket.key, streamed: true }),
  });

  return { ticket: pending.reduce(relinked, ticket), change: push };
};

export type ChatLinkChanges = ReturnType<typeof useChatLinkChanges>;
