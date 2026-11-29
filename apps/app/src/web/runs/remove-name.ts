import { isTicketKey } from '@visor/shared/tasks/local-tasks';
import { isChat } from '@visor/shared/types';
import type { Ticket } from '@visor/shared/types';

const TITLE_LIMIT = 60;

export const removeName = (ticket: Pick<Ticket, 'key' | 'kind' | 'summary'>) => {
  if (isTicketKey(ticket.key)) return ticket.key;

  const title =
    ticket.summary.length > TITLE_LIMIT
      ? `${ticket.summary.slice(0, TITLE_LIMIT - 1).trimEnd()}…`
      : ticket.summary;

  return `“${title}”`;
};

export const removeTitle = (ticket: Pick<Ticket, 'key' | 'kind' | 'summary'>) =>
  isChat(ticket) ? 'this chat' : removeName(ticket);
