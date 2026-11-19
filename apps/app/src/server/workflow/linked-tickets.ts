import { type ItemLinks, relinkedTickets } from '@visor/shared/chats';

import type { StoredItem } from './documents';

type Tickets = Pick<StoredItem, 'linkedTicket' | 'linkedTickets'>;

/** Changes an item's Jira tickets in place, as `relinkedTickets` reads the change. */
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
