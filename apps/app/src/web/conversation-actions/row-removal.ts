import type { LocalTask } from '@visor/shared/tasks/local-tasks';
import { isChat } from '@visor/shared/types';
import type { Ticket } from '@visor/shared/types';

export const taskForRemoval = (ticket: Ticket, tasks: readonly LocalTask[] | undefined) =>
  !isChat(ticket) && ticket.source === 'local'
    ? tasks?.find(({ id }) => id === ticket.key)
    : undefined;
