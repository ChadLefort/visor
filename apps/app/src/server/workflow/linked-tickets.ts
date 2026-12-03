import { relinkedTickets } from '@visor/shared/chats/chats';
import type { ItemLinks } from '@visor/shared/chats/chats';

import type { StoredItem } from './documents';

type Tickets = Pick<StoredItem, 'linkedTicket' | 'linkedTickets'>;

export const relinkTickets = (
  item: Tickets,
  links: Pick<ItemLinks, 'linkedTicket' | 'linkedTickets' | 'unlinkTicket'>,
) => {
  const { linkedTicket, linkedTickets } = relinkedTickets(item, links);

  if (linkedTicket) item.linkedTicket = linkedTicket;
  else delete item.linkedTicket;

  if (linkedTickets) item.linkedTickets = linkedTickets;
  else delete item.linkedTickets;
};
