import { isTicketKey } from '@visor/shared/tasks/local-tasks';
import { isChat, type Ticket } from '@visor/shared/types';

const TITLE_LIMIT = 60;

/**
 * What the Remove dialog calls a conversation: a ticket by its key, a chat as "this chat", and
 * anything else, like a chat that took on stages, by its title rather than its generated key.
 */
export const removeName = (ticket: Pick<Ticket, 'key' | 'kind' | 'summary'>) => {
  if (isTicketKey(ticket.key)) return ticket.key;

  const title =
    ticket.summary.length > TITLE_LIMIT
      ? `${ticket.summary.slice(0, TITLE_LIMIT - 1).trimEnd()}…`
      : ticket.summary;

  return `“${title}”`;
};

/** The conversation as the dialog's title names it. */
export const removeTitle = (ticket: Pick<Ticket, 'key' | 'kind' | 'summary'>) =>
  isChat(ticket) ? 'this chat' : removeName(ticket);
