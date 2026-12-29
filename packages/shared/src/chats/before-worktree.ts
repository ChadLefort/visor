import { requiresRepository, runsOffHost, worksInVm } from './ticket';
import type { Ticket } from './ticket';

export const canChangeProject = (ticket: Pick<Ticket, 'kind' | 'workspace' | 'repository'>) =>
  requiresRepository(ticket) && !ticket.workspace && Boolean(ticket.repository);

export const canCarryOnHere = (
  ticket: Pick<Ticket, 'repository' | 'starting' | 'workspace' | 'workspaceRuntime'>,
) =>
  runsOffHost(ticket.workspaceRuntime) &&
  Boolean(ticket.repository) &&
  !ticket.starting &&
  !worksInVm(ticket);
