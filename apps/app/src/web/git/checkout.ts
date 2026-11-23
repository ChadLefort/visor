import { isChat, type Ticket } from '@visor/shared/types';

/** Whether a conversation has a checkout yet: a ticket once Visor made its worktree, a chat at once. */
export const hasCheckout = (ticket: Pick<Ticket, 'kind' | 'workspace' | 'repository'>) =>
  Boolean(ticket.workspace) || (isChat(ticket) && Boolean(ticket.repository));
