import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';

export const hasCheckout = (ticket: Pick<Ticket, 'kind' | 'workspace' | 'repository'>) =>
  Boolean(ticket.workspace) || (isChat(ticket) && Boolean(ticket.repository));
