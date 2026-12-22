import { isTicketKey } from '../tasks/local-tasks';
import type { LocalTask } from '../tasks/local-tasks';
import { isChat } from './ticket';
import type { Ticket } from './ticket';

const TITLE_LIMIT = 60;

const removeName = (ticket: Pick<Ticket, 'key' | 'kind' | 'summary'>) => {
  if (isTicketKey(ticket.key)) return ticket.key;

  const title =
    ticket.summary.length > TITLE_LIMIT
      ? `${ticket.summary.slice(0, TITLE_LIMIT - 1).trimEnd()}…`
      : ticket.summary;

  return `“${title}”`;
};

export const removeTitle = (ticket: Pick<Ticket, 'key' | 'kind' | 'summary'>) =>
  isChat(ticket) ? 'this chat' : removeName(ticket);

export const removeNote = (ticket: Pick<Ticket, 'key' | 'kind' | 'summary' | 'source'>) => {
  const name = isChat(ticket) ? `“${ticket.summary}”` : removeName(ticket);
  const jira = ticket.source === 'jira' ? ', and Jira is not changed' : '';

  return `Visor stops and ${name} leaves the list. Its artifacts are deleted. Its files, worktree and branch stay on disk${jira}.`;
};

export const removeLabel = (ticket: Pick<Ticket, 'source'>) =>
  ticket.source === 'local' ? 'Delete local task' : 'Remove ticket';

export const deleteTaskNote = ({ title }: Pick<LocalTask, 'title'>) =>
  `Remove “${title}” from the sidebar? Running work stops; the worktree is kept.`;

export const TASK_CHANGED = 'The task changed. Cancel and review it before deleting.';

export const taskForRemoval = (ticket: Ticket, tasks: readonly LocalTask[] | undefined) =>
  !isChat(ticket) && ticket.source === 'local'
    ? tasks?.find(({ id }) => id === ticket.key)
    : undefined;
