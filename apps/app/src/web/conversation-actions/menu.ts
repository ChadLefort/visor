import { isArchived } from '@visor/shared/archive';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import { isSnoozed } from '@visor/shared/notices';
import type { LocalTask } from '@visor/shared/tasks/local-tasks';
import { isChat, type Ticket } from '@visor/shared/types';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import {
  AlarmClock,
  AlarmClockOff,
  Archive,
  ArchiveRestore,
  Copy,
  Link2,
  Pin,
  PinOff,
  Trash2,
} from 'lucide-react';

import { isPinned } from '~/web/pins/hooks';

export type Picked = { ticket: Ticket; pinned: boolean; task?: LocalTask };

/**
 * The selected rows the dashboard or the archived list still has, in the order they were picked.
 * `archived` holds the archived rows the page has read, which the dashboard doesn't list.
 */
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
    const task =
      !isChat(ticket) && ticket.source === 'local'
        ? dashboard?.localTasks?.find((candidate) => candidate.id === key)
        : undefined;

    return [{ ticket, pinned: isPinned(dashboard, { kind: 'item', key }), task }];
  });
};

const noun = ({ ticket, task }: Picked) => {
  if (isChat(ticket)) return 'chats';

  return task ? 'local tasks' : 'tickets';
};

/** Local tasks are deleted, as their own menu says; anything else, or a mix, is removed. */
export const removeVerb = (items: readonly Picked[]) =>
  items.every((item) => item.task) ? 'Delete' : 'Remove';

/** Remove 3 tickets, Delete 2 local tasks, or Remove 4 conversations for a mix. */
export const removeLabel = (items: readonly Picked[]) => {
  const nouns = new Set(items.map(noun));
  const [only] = nouns;

  return `${removeVerb(items)} ${items.length} ${nouns.size === 1 ? only : 'conversations'}`;
};

const isJiraTicket = ({ ticket }: Picked) => !isChat(ticket) && ticket.source === 'jira';

type BulkActions = {
  setPinned: (pinned: boolean) => void;
  snooze: () => void;
  unsnooze: () => void;
  setArchived: (archived: boolean) => void;
  copyKeys: () => void;
  copyLinks: () => void;
  remove: () => void;
  pending: boolean;
};

/**
 * The menu for several selected rows: only what each row's own menu offers that makes sense for all
 * of them at once. Opening a conversation, Jira or a pull request is for one row.
 */
export const bulkMenuSections = (
  items: readonly Picked[],
  actions: BulkActions,
): ContextMenuSections => {
  const pin = items.some((item) => !item.pinned);
  const snoozed = items.every((item) => isSnoozed(item.ticket));
  const archive = items.some((item) => !isArchived(item.ticket));
  const jira = items.every(isJiraTicket);

  return [
    [
      {
        id: 'pin',
        label: pin ? 'Pin' : 'Unpin',
        icon: pin ? Pin : PinOff,
        onAction: () => actions.setPinned(pin),
      },
      snoozed
        ? {
            id: 'unsnooze',
            label: 'Unsnooze',
            icon: AlarmClockOff,
            isDisabled: actions.pending,
            onAction: actions.unsnooze,
          }
        : {
            id: 'snooze',
            label: 'Snooze',
            icon: AlarmClock,
            isDisabled: actions.pending,
            onAction: actions.snooze,
          },
      {
        id: archive ? 'archive' : 'unarchive',
        label: archive ? 'Archive' : 'Unarchive',
        icon: archive ? Archive : ArchiveRestore,
        isDisabled: actions.pending,
        onAction: () => actions.setArchived(archive),
      },
    ],
    [
      jira && {
        id: 'copy-keys',
        label: 'Copy ticket keys',
        icon: Copy,
        onAction: actions.copyKeys,
      },
      jira && {
        id: 'copy-links',
        label: 'Copy ticket links',
        icon: Link2,
        onAction: actions.copyLinks,
      },
    ],
    [
      {
        id: 'remove',
        label: removeLabel(items),
        icon: Trash2,
        tone: 'danger',
        onAction: actions.remove,
      },
    ],
  ];
};
