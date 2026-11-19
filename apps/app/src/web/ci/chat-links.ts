import { relinkedTickets } from '@visor/shared/chats';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import type { Dashboard } from '@visor/shared/dashboard';
import { PULL_REQUEST_URL } from '@visor/shared/github';
import type { Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import * as z from 'zod/mini';

import { conversation, keyed } from '@/web/data/conversations';
import { DASHBOARD_KEY, snapshotKey } from '@/web/data/query-keys';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { confirmInto, useOptimisticChanges } from '@/web/shared/useOptimisticChanges';

import { ticketPulls } from './pulls';

/** A chat's Jira ticket or one of its pull requests, linked or taken off. */
const ChatLinkChangeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ticket'),
    key: z.string(),
    summary: z.optional(z.string()),
    set: z.boolean(),
  }),
  z.object({ kind: z.literal('pull'), url: z.string(), set: z.boolean() }),
]);

export type ChatLinkChange = z.infer<typeof ChatLinkChangeSchema>;

type TicketChange = Extract<ChatLinkChange, { kind: 'ticket' }>;

// Tickets and pull requests join a chat and come off one at a time; the first ticket is its primary.
const ticketBody = ({ key, summary, set }: TicketChange) => {
  if (!set) return { unlinkTicket: key };

  const short = summary?.slice(0, 300);

  return { linkedTickets: [{ key, ...(short ? { summary: short } : {}) }] };
};

export const chatLinkBody = (change: ChatLinkChange) => {
  if (change.kind === 'ticket') return ticketBody(change);

  return change.set ? { pullRequest: change.url } : { unlinkPullRequest: change.url };
};

/** The conversation as it reads once the change is made, as the backend records it. */
export const relinked = (item: Ticket, change: ChatLinkChange): Ticket => {
  if (change.kind === 'ticket') {
    const { linkedTicket: _primary, linkedTickets: _others, ...rest } = item;

    return { ...rest, ...relinkedTickets(item, ticketBody(change)) };
  }

  const next = { ...item };

  const others = ticketPulls(item).filter((pull) => pull.url !== change.url);
  const number = Number(PULL_REQUEST_URL.exec(change.url)?.[3] ?? 0);

  if (!change.set && next.pullRequest?.url === change.url) delete next.pullRequest;

  return { ...next, pullRequests: change.set ? [...others, { number, url: change.url }] : others };
};

/** The dashboard with one conversation changed, wherever it lists it. */
export const withConversation = (
  dashboard: Dashboard,
  key: string,
  update: (item: Ticket) => Ticket,
): Dashboard => {
  const each = (item: Ticket) => (item.key === key ? update(item) : item);

  return {
    ...dashboard,
    tickets: dashboard.tickets.map(each),
    ...(dashboard.chats ? { chats: dashboard.chats.map(each) } : {}),
  };
};

const changeName = (change: ChatLinkChange) => {
  if (change.kind === 'ticket') return change.key;

  const [, , repo, number] = PULL_REQUEST_URL.exec(change.url) ?? [];

  return repo ? `${repo}#${number}` : change.url;
};

/**
 * A running chat's ticket and pull requests, each change shown at once and sent behind it, and
 * rolled back with a toast if the backend refuses it.
 */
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
