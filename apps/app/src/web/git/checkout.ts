import { isChat } from '@visor/shared/types';
import type { Ticket } from '@visor/shared/types';

export const hasCheckout = (ticket: Pick<Ticket, 'kind' | 'workspace' | 'repository'>) =>
  Boolean(ticket.workspace) || (isChat(ticket) && Boolean(ticket.repository));
