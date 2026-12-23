import { isChat, requiresRepository } from './ticket';
import type { Ticket } from './ticket';

export const canChangeProject = (ticket: Pick<Ticket, 'kind' | 'workspace' | 'repository'>) =>
  requiresRepository(ticket) && !ticket.workspace && Boolean(ticket.repository);

export const canChangeRuntime = (ticket: Pick<Ticket, 'kind' | 'workspace' | 'starting'>) =>
  isChat(ticket) && !ticket.workspace && !ticket.starting;
