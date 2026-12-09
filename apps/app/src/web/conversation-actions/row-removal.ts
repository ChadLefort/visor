import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { LocalTask } from '@visor/shared/tasks/local-tasks';

export const taskForRemoval = (ticket: Ticket, tasks: readonly LocalTask[] | undefined) =>
  !isChat(ticket) && ticket.source === 'local'
    ? tasks?.find(({ id }) => id === ticket.key)
    : undefined;
