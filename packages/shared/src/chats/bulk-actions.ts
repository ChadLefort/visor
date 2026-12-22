import { conversationsOf } from '../home/dashboard';
import type { Dashboard } from '../home/dashboard';
import { isPinned } from '../home/pins';
import { isSnoozed } from '../notifications/notices';
import type { LocalTask } from '../tasks/local-tasks';
import { isArchived, removeTakesRuns } from './archive';
import type { RemovableRuns } from './chats';
import { taskForRemoval } from './removal';
import { canMarkDone, isChat } from './ticket';
import type { Ticket } from './ticket';

export type Picked = { ticket: Ticket; pinned: boolean; task?: LocalTask };

export const pickedItems = (
  dashboard: Dashboard | undefined,
  keys: readonly string[],
  archived: readonly Ticket[] = [],
) => {
  const items = new Map(
    [...archived, ...conversationsOf(dashboard)].map((item) => [item.key, item]),
  );

  return keys.flatMap((key): Picked[] => {
    const ticket = items.get(key);

    if (!ticket) return [];

    // As from a ticket's own menu, a local task goes with its task, not only its run.
    return [
      {
        ticket,
        pinned: isPinned(dashboard, { kind: 'item', key }),
        task: taskForRemoval(ticket, dashboard?.localTasks),
      },
    ];
  });
};

export const itemsWithRuns = (items: readonly Picked[], conversations: readonly Ticket[]) =>
  items.filter(({ ticket, task }) => !task && removeTakesRuns(ticket, conversations));

const noun = ({ ticket, task }: Picked) => {
  if (isChat(ticket)) return 'chats';

  return task ? 'local tasks' : 'tickets';
};

const removeVerb = (items: readonly Picked[]) =>
  items.every((item) => item.task) ? 'Delete' : 'Remove';

const bulkRemoveLabel = (items: readonly Picked[]) => {
  const nouns = new Set(items.map(noun));
  const [only] = nouns;

  return `${removeVerb(items)} ${items.length} ${nouns.size === 1 ? only : 'conversations'}`;
};

const isJiraTicket = ({ ticket }: Picked) => !isChat(ticket) && ticket.source === 'jira';

export const bulkOffers = (items: readonly Picked[]) => {
  const pinned = items.some((item) => !item.pinned);
  const snoozed = !items.every((item) => isSnoozed(item.ticket));
  const archived = items.some((item) => !isArchived(item.ticket));
  const jira = items.every(isJiraTicket);
  const done = items.every((item) => canMarkDone(item.ticket));

  return {
    pin: { label: pinned ? 'Pin' : 'Unpin', to: pinned },
    snooze: { label: snoozed ? 'Snooze' : 'Unsnooze', to: snoozed },
    finish: done ? { label: 'Mark done' } : undefined,
    archive: { label: archived ? 'Archive' : 'Unarchive', to: archived },
    copyKeys: jira ? { label: 'Copy ticket keys' } : undefined,
    copyLinks: jira ? { label: 'Copy ticket links' } : undefined,
    remove: { label: bulkRemoveLabel(items) },
  };
};

export const chatCount = (count: number) => `${count} ${count === 1 ? 'chat' : 'chats'}`;

export type RunsChoice = { runs: boolean; seen: string[] };

export const defaultRunsChoice = ({ runs, choice }: RemovableRuns): RunsChoice => ({
  runs: choice?.ticked ?? false,
  seen: runs.map(({ key }) => key),
});

export const bulkRemoval = (items: readonly Picked[], choices: readonly RunsChoice[]) => {
  const taking = choices.some(({ runs }) => runs);
  const jira = items.some(({ ticket }) => ticket.source === 'jira');

  return {
    verb: removeVerb(items),
    title: `${bulkRemoveLabel(items)}${taking ? ' and their runs' : ''}?`,
    notes: [
      `Visor stops each one and they leave the list. Their artifacts are deleted. Their files, worktrees and branches stay on disk${jira ? ', and Jira is not changed' : ''}.`,
      ...(taking ? ['Their runs leave with them.'] : []),
      ...(choices.some(({ runs }) => !runs)
        ? ['Runs still working stay as conversations of their own.']
        : []),
      ...(items.some(({ task }) => task) ? ['Their local tasks are deleted too.'] : []),
    ],
  };
};
