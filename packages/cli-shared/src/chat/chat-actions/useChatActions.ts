import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { removeLabel } from '@visor/shared/chats/removal';
import { canMarkDone, canMoveToProject, hasStages, isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { isPinned } from '@visor/shared/home/pins';
import { linkTitle } from '@visor/shared/link-picker/offer';
import { isSnoozed } from '@visor/shared/notifications/notices';

import { conversationActions, setPinned, snoozeChat } from '../backend/actions';
import { useDashboardPart, useProjects } from '../backend/live';
import { useRun } from '../conversation/useRun';
import { useChatStore } from '../screen/store';
import type { ChatPage } from '../screen/store';
import { useArchive } from '../screen/useArchive';
import { CHAT_LINKS } from './chat-links';
import { useChatTicket } from './useChatTicket';

type ChatAction = {
  id: string;
  key: string;
  label: string;
  icon: string;
  color: CliColor;
  run: () => void;
};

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
    archived: archive.archived,
    archive: () => {
      store.getState().open();
      archive.toggle();
    },
    rename: () => {
      const { key: open, openChat, closeAgent, edit } = store.getState();

      if (open === key) closeAgent();
      else openChat(key);

      edit({ what: 'title' }, ticket?.summary);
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
  {
    id: 'archive',
    key: 'a',
    label: quick.archived ? 'Unarchive' : 'Archive',
    icon: icons.archive,
    color: 'muted',
    run: quick.archive,
  },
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
    label: linkTitle(CHAT_LINKS),
    icon: icons.plug,
    color: 'purple',
    run: () => onPage('chat-links'),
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

export const useChatActions = (key: string | undefined, onPage: OnPage): ChatAction[] => {
  const ticket = useChatTicket(key);
  const projects = useProjects();
  const quick = useQuickActions(ticket);

  if (!ticket) return [];

  return [
    ...listActions(ticket, quick, onPage),
    ...flowActions(ticket, quick, canMoveToProject(ticket, projects), onPage),
  ].filter((action) => action !== false);
};
