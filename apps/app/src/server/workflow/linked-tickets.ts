import { chatTickets, relinkedTickets } from '@visor/shared/chats/chats';
import type { ItemLinks } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';

import type { StoredItem } from './documents';

type Tickets = Pick<StoredItem, 'linkedTicket' | 'linkedTickets' | 'selfLinked'>;

type TicketChange = Pick<ItemLinks, 'linkedTicket' | 'linkedTickets' | 'unlinkTicket'>;

const relinkTickets = (item: Tickets, links: TicketChange) => {
  const { linkedTicket, linkedTickets } = relinkedTickets(item, links);

  if (linkedTicket) item.linkedTicket = linkedTicket;
  else delete item.linkedTicket;

  if (linkedTickets) item.linkedTickets = linkedTickets;
  else delete item.linkedTickets;
};

const keepSelfLinked = (item: Tickets, keys: string[]) => {
  if (keys.length) item.selfLinked = keys;
  else delete item.selfLinked;
};

export const ownerLinksTickets = (item: Tickets, links: TicketChange) => {
  relinkTickets(item, links);

  const named = new Set(
    [links.linkedTicket, ...(links.linkedTickets ?? [])].map((ticket) => ticket?.key),
  );

  const linked = new Set(chatTickets(item).map(({ key }) => key));

  keepSelfLinked(
    item,
    (item.selfLinked ?? []).filter((key) => linked.has(key) && !named.has(key)),
  );
};

export const agentLinksTicket = (item: Tickets, ticket: NonNullable<Ticket['linkedTicket']>) => {
  const known = chatTickets(item).some(({ key }) => key === ticket.key);

  relinkTickets(item, { linkedTickets: [ticket] });

  if (!known) keepSelfLinked(item, [...(item.selfLinked ?? []), ticket.key]);
};
