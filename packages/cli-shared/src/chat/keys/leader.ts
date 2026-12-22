import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { draftKeyOf } from '../screen/store';
import type { ChatStore } from '../screen/store';
import { parentChat } from '../side-chat/parent-chat';
import type { ChatLayout } from '../window/layout';

export type LeaderItem = {
  key: string;
  label: string;
  icon: string;
  color: CliColor;
  run: () => void;
};

type LeaderOptions = {
  store: ChatStore;
  layout: ChatLayout;
  lists?: () => void;
  archive: { archived: boolean; toggle: () => void };
  leave: () => void;
};

export const toggleDetails = (store: ChatStore, layout: ChatLayout) => {
  const { showDetails, key } = store.getState();

  if (key === undefined) return;

  if (layout.details !== 'hidden') return showDetails(false);

  showDetails(true, 'details');
};

export const toggleSidebar = (store: ChatStore, layout: ChatLayout) =>
  store.getState().showSidebar(layout.sidebar === 'hidden');

const sideChatItems = ({ store }: LeaderOptions): LeaderItem[] => {
  const parent = parentChat(store.getState());

  return parent
    ? [
        {
          key: 'b',
          label: 'Back to the chat',
          icon: icons.back,
          color: 'primary',
          run: parent.open,
        },
      ]
    : [];
};

const chatItems = ({ store, layout, lists, archive }: LeaderOptions): LeaderItem[] => {
  const { focus, open, showTab, toggleFocused } = store.getState();

  return [
    {
      key: 'd',
      label: 'Details',
      icon: icons.checklist,
      color: 'info',
      run: () => toggleDetails(store, layout),
    },
    {
      key: 'g',
      label: 'Changes',
      icon: icons.gitBranch,
      color: 'orange',
      run: () => showTab('changes'),
    },
    {
      key: 'l',
      label: 'History',
      icon: icons.history,
      color: 'secondary',
      run: () => showTab('history'),
    },
    { key: 'u', label: 'Usage', icon: icons.gauge, color: 'warn', run: () => open('usage') },
    ...(lists
      ? [
          {
            key: 's',
            label: 'Subagents and runs',
            icon: icons.robot,
            color: 'info' as const,
            run: lists,
          },
        ]
      : []),
    {
      key: 'c',
      label: 'Conversation',
      icon: icons.chat,
      color: 'primary',
      run: () => focus('transcript'),
    },
    {
      key: 'r',
      label: 'Chat actions',
      icon: icons.more,
      color: 'orange',
      run: () => open('chat-actions'),
    },
    { key: 'z', label: 'Focus', icon: icons.search, color: 'secondary', run: toggleFocused },
    {
      key: 'a',
      label: archive.archived ? 'Unarchive' : 'Archive',
      icon: icons.archive,
      color: 'muted',
      run: archive.toggle,
    },
  ];
};

const startItems = (store: ChatStore): LeaderItem[] => {
  const { open } = store.getState();

  return [
    {
      key: 'f',
      label: 'Where it runs',
      icon: icons.folder,
      color: 'info',
      run: () => open('where'),
    },
    { key: 'L', label: 'Link work', icon: icons.jira, color: 'info', run: () => open('link') },
  ];
};

export const leaderItems = (options: LeaderOptions): LeaderItem[] => {
  const { store, layout, leave } = options;
  const { key, newChat, open, write } = store.getState();

  return [
    {
      key: 'o',
      label: 'Go to...',
      icon: icons.search,
      color: 'primary',
      run: () => open('palette'),
    },
    { key: 'n', label: 'New chat', icon: icons.plus, color: 'success', run: newChat },
    {
      key: 'e',
      label: 'Chats',
      icon: icons.chat,
      color: 'info',
      run: () => toggleSidebar(store, layout),
    },
    { key: 'w', label: 'Work', icon: icons.checklist, color: 'orange', run: () => open('work') },
    ...sideChatItems(options),
    ...(key === undefined ? startItems(store) : chatItems(options)),
    {
      key: 'A',
      label: 'Archived chats',
      icon: icons.archive,
      color: 'muted',
      run: () => open('archived'),
    },
    { key: 'm', label: 'Model', icon: icons.robot, color: 'purple', run: () => open('model') },
    {
      key: 'T',
      label: 'Thinking level',
      icon: icons.brain,
      color: 'purple',
      run: () => open('thinking'),
    },
    { key: 't', label: 'Theme', icon: icons.palette, color: 'purple', run: () => open('theme') },
    { key: 'i', label: 'Write', icon: icons.pencil, color: 'success', run: write },
    {
      key: 'S',
      label: 'Stash draft',
      icon: icons.archive,
      color: 'warn',
      run: () => store.getState().stash(draftKeyOf(store.getState())),
    },
    { key: 'q', label: 'Leave', icon: icons.goodbye, color: 'muted', run: leave },
  ];
};
