import { isChat } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';

export const hasCheckout = (ticket: Pick<Ticket, 'kind' | 'workspace' | 'repository'>) =>
  Boolean(ticket.workspace) || (isChat(ticket) && Boolean(ticket.repository));
