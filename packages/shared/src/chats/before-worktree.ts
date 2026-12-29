import { requiresRepository } from './ticket';
import type { Ticket } from './ticket';

export const canChangeProject = (ticket: Pick<Ticket, 'kind' | 'workspace' | 'repository'>) =>
  requiresRepository(ticket) && !ticket.workspace && Boolean(ticket.repository);
