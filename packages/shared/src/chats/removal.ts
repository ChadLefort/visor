import { isTicketKey } from '../tasks/local-tasks';
import type { LocalTask } from '../tasks/local-tasks';
import { isChat, worksInVm } from './ticket';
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

type Worked = Pick<Ticket, 'workspace' | 'workspaceMode'>;

const worksInVmWorktree = (ticket: Worked) =>
  ticket.workspaceMode === 'worktree' && worksInVm(ticket);

const whatStays = (ticket: Worked) =>
  worksInVmWorktree(ticket)
    ? 'If its worktree has its own VM and no other chat uses it, both go too, and its commits stay in a branch on this computer'
    : 'Its files, worktree and branch stay on disk';

export const whatStaysOf = (tickets: readonly Worked[]) =>
  tickets.some(worksInVmWorktree)
    ? 'A worktree with its own VM goes with its last chat, and its commits stay in a branch on this computer. Other files, worktrees and branches stay on disk'
    : 'Their files, worktrees and branches stay on disk';

export const removeNote = (
  ticket: Pick<Ticket, 'key' | 'kind' | 'summary' | 'source'> & Worked,
) => {
  const name = isChat(ticket) ? `“${ticket.summary}”` : removeName(ticket);
  const jira = ticket.source === 'jira' ? ', and Jira is not changed' : '';

  return `Visor stops and ${name} leaves the list. Its artifacts are deleted. ${whatStays(ticket)}${jira}.`;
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
