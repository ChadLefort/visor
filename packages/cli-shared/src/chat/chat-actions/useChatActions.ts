import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import type { Command } from '@visor/cli-shared/navigation/moves';
import { icons } from '@visor/cli-shared/theme/icons';
import { removeLabel } from '@visor/shared/chats/removal';
import { canMarkDone, canMoveToProject, hasStages, isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { ticketCopies } from '@visor/shared/chats/ticket-copies';
import { isPinned } from '@visor/shared/home/pins';
import { chatOffer, linkTitle } from '@visor/shared/link-picker/offer';
import { isSnoozed } from '@visor/shared/notifications/notices';

import { conversationActions, setPinned, snoozeChat } from '../backend/actions';
import { useDashboardPart, useProjects } from '../backend/live';
import { useChatStore } from '../screen/store';
import type { ChatPage } from '../screen/store';
import type { ChatGroup } from '../sidebar/chat-groups';
import { useRowSteps } from '../sidebar/useRowSteps';
import { useArchive } from './useArchive';
import { useChatTicket } from './useChatTicket';

type ChatAction = Command & { id: string };

const useQuickActions = (ticket?: Ticket) => {
  const { chats } = useApp();
  const store = useChatStore();
  const run = useRun();
  const { toast } = useToast();
  const key = ticket?.key ?? '';
  const pinned = useDashboardPart((data) => isPinned(data, { kind: 'item', key })) ?? false;
  const archive = useArchive(key);
  const actions = conversationActions(chats, key);

  const now = (action: () => Promise<unknown>, done: string) => () => {
    store.getState().open();

    run(async () => {
      await action();
      toast(done);
    });
  };

  return {
    pinned,
    pin: now(() => setPinned(chats, key, !pinned), pinned ? 'Unpinned.' : 'Pinned.'),
    wake: now(() => snoozeChat(chats, key), 'Back with your other chats.'),
    continueAsChat: now(actions.continueAsChat, 'This goes on as a chat.'),
    finish: now(actions.finish, 'Marked done.'),
    archive,
    rename: () => {
      const { key: open, openChat, closeAgent, edit } = store.getState();

      if (open === key) closeAgent();
      else openChat(key);

      edit({ what: 'title', back: { pane: 'composer' } }, ticket?.summary);
    },
  };
};

type Quick = ReturnType<typeof useQuickActions>;

type OnPage = (page: ChatPage) => void;

const listActions = (ticket: Ticket, quick: Quick, onPage: OnPage): (ChatAction | false)[] => [
  {
    id: 'pin',
    key: 'p',
    label: quick.pinned ? 'Unpin' : 'Pin',
    icon: icons.pin,
    color: 'orange',
    run: quick.pin,
  },
  isSnoozed(ticket)
    ? {
        id: 'unsnooze',
        key: 's',
        label: 'Unsnooze',
        icon: icons.snooze,
        color: 'info',
        run: quick.wake,
      }
    : {
        id: 'snooze',
        key: 's',
        label: 'Snooze',
        icon: icons.snooze,
        color: 'info',
        run: () => onPage('snooze'),
      },
  quick.archive,
  isChat(ticket) && {
    id: 'rename',
    key: 'e',
    label: 'Rename',
    icon: icons.pencil,
    color: 'success',
    run: quick.rename,
  },
];

const flowActions = (
  ticket: Ticket,
  quick: Quick,
  movable: boolean,
  onPage: OnPage,
): (ChatAction | false)[] => [
  movable && {
    id: 'move-chat',
    key: 'm',
    label: 'Move to project',
    icon: icons.folder,
    color: 'blue',
    run: () => onPage('move-chat'),
  },
  hasStages(ticket) && {
    id: 'continue-as-chat',
    key: 'c',
    label: 'Continue as chat',
    icon: icons.chat,
    color: 'primary',
    run: quick.continueAsChat,
  },
  canMarkDone(ticket) && {
    id: 'finish',
    key: 'd',
    label: 'Mark done',
    icon: icons.checkmark,
    color: 'success',
    run: quick.finish,
  },
  isChat(ticket) && {
    id: 'chat-links',
    key: 'l',
    label: linkTitle(chatOffer([])),
    icon: icons.plug,
    color: 'purple',
    run: () => onPage('chat-links'),
  },
  ticketCopies(ticket).length > 0 && {
    id: 'copy',
    key: 'y',
    label: 'Copy...',
    icon: icons.copy,
    color: 'secondary',
    run: () => onPage('copy'),
  },
  {
    id: 'remove-chat',
    key: 'x',
    label: isChat(ticket) ? 'Remove chat' : removeLabel(ticket),
    icon: icons.trash,
    color: 'error',
    run: () => onPage('remove-chat'),
  },
];

const useMoveActions = (key: string, groups: readonly ChatGroup[]): (ChatAction | false)[] => {
  const store = useChatStore();
  const step = useRowSteps(groups);

  const closing = (move?: () => void) =>
    move &&
    (() => {
      store.getState().open();
      move();
    });

  const up = closing(step(key, -1));
  const down = closing(step(key, 1));

  return [
    up !== undefined && {
      id: 'up',
      key: 'K',
      label: 'Move up',
      icon: icons.scrollUp,
      color: 'secondary',
      run: up,
    },
    down !== undefined && {
      id: 'down',
      key: 'J',
      label: 'Move down',
      icon: icons.scrollDown,
      color: 'secondary',
      run: down,
    },
  ];
};

export const useChatActions = (
  key: string | undefined,
  groups: readonly ChatGroup[],
  onPage: OnPage,
): ChatAction[] => {
  const ticket = useChatTicket(key);
  const projects = useProjects();
  const quick = useQuickActions(ticket);
  const moves = useMoveActions(key ?? '', groups);

  if (!ticket) return [];

  return [
    ...listActions(ticket, quick, onPage),
    ...moves,
    ...flowActions(ticket, quick, canMoveToProject(ticket, projects), onPage),
  ].filter((action) => action !== false);
};
