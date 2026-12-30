import * as z from 'zod/mini';

import { parsePullUrl } from '../github/github';
import { ticketPulls } from '../home/dashboard';
import { relinkedTickets, ticketLink } from './chats';
import type { Ticket } from './ticket';

export const ChatLinkChangeSchema = z.discriminatedUnion('kind', [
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

const ticketBody = ({ key, summary, set }: TicketChange) =>
  set ? { linkedTickets: [ticketLink(key, summary)] } : { unlinkTicket: key };

export const chatLinkBody = (change: ChatLinkChange) => {
  if (change.kind === 'ticket') return ticketBody(change);

  return change.set ? { pullRequests: [change.url] } : { unlinkPullRequest: change.url };
};

export const relinked = (item: Ticket, change: ChatLinkChange): Ticket => {
  if (change.kind === 'ticket') {
    const { linkedTicket: _primary, linkedTickets: _others, ...rest } = item;

    return { ...rest, ...relinkedTickets(item, ticketBody(change)) };
  }

  const next = { ...item };

  const others = ticketPulls(item).filter((pull) => pull.url !== change.url);
  const number = Number(parsePullUrl(change.url)?.number ?? 0);

  if (!change.set && next.pullRequest?.url === change.url) delete next.pullRequest;

  return { ...next, pullRequests: change.set ? [...others, { number, url: change.url }] : others };
};
