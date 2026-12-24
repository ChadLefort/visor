import { isTicketKey } from '../tasks/local-tasks';
import type { LocalTask } from '../tasks/local-tasks';
import { isChat, worksInVm } from './ticket';
import type { Ticket } from './ticket';

const removeName = (ticket: Pick<Ticket, 'key' | 'kind' | 'summary'>) => {
  if (isTicketKey(ticket.key)) return ticket.key;

  const title =
    ticket.summary.length > REMOVAL_WORDS.titleLimit
      ? `${ticket.summary.slice(0, REMOVAL_WORDS.titleLimit - 1).trimEnd()}…`
      : ticket.summary;

  return `“${title}”`;
};

export const removeTitle = (ticket: Pick<Ticket, 'key' | 'kind' | 'summary'>) =>
  isChat(ticket) ? 'this chat' : removeName(ticket);

type Worked = Pick<Ticket, 'workspace' | 'workspaceMode'>;

const worksInVmWorktree = (ticket: Worked) =>
  ticket.workspaceMode === 'worktree' && worksInVm(ticket);

export const REMOVAL_WORDS = {
  one: {
    note: 'Visor stops and {name} leaves the list. Its artifacts are deleted.',
    stays: 'Its files, worktree and branch stay on disk',
    vmGoes:
      'If its worktree has its own VM and no other chat uses it, both go too, and its commits stay in a branch on this computer',
    andRuns: ' and its runs',
    runs: 'Its runs leave with it.',
    tasks: 'Its local task is deleted too.',
  },
  several: {
    note: 'Visor stops each one and they leave the list. Their artifacts are deleted.',
    stays: 'Their files, worktrees and branches stay on disk',
    vmGoes:
      'A worktree with its own VM goes with its last chat, and its commits stay in a branch on this computer. Other files, worktrees and branches stay on disk',
    andRuns: ' and their runs',
    runs: 'Their runs leave with them.',
    tasks: 'Their local tasks are deleted too.',
  },
  jira: ', and Jira is not changed',
  kept: 'Runs still working stay as conversations of their own.',
  titleLimit: 60,
};

type Removed = Pick<Ticket, 'key' | 'kind' | 'summary' | 'source'> & Worked;

const noteOf = ({ note, stays, vmGoes }: typeof REMOVAL_WORDS.one, tickets: readonly Removed[]) => {
  const what = tickets.some(worksInVmWorktree) ? vmGoes : stays;
  const jira = tickets.some(({ source }) => source === 'jira') ? REMOVAL_WORDS.jira : '';

  return `${note} ${what}${jira}.`;
};

export const removeNote = (ticket: Removed) =>
  noteOf(REMOVAL_WORDS.one, [ticket]).replace('{name}', () =>
    isChat(ticket) ? `“${ticket.summary}”` : removeName(ticket),
  );

export const removeAllNote = (tickets: readonly Removed[]) =>
  noteOf(REMOVAL_WORDS.several, tickets);

export const removeLabel = (ticket: Pick<Ticket, 'source'>) =>
  ticket.source === 'local' ? 'Delete local task' : 'Remove ticket';

export const deleteTaskNote = ({ title }: Pick<LocalTask, 'title'>) =>
  `Remove “${title}” from the sidebar? Running work stops; the worktree is kept.`;

export const TASK_CHANGED = 'The task changed. Cancel and review it before deleting.';

export const taskForRemoval = (ticket: Ticket, tasks: readonly LocalTask[] | undefined) =>
  !isChat(ticket) && ticket.source === 'local'
    ? tasks?.find(({ id }) => id === ticket.key)
    : undefined;
