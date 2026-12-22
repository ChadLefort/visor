import type { Command } from '@visor/cli-shared/navigation/moves';
import { icons } from '@visor/cli-shared/theme/icons';

import type { ChatLayout } from '../screen/layout';
import { parentChat } from '../screen/parent-chat';
import { draftKeyOf } from '../screen/store';
import type { ChatStore } from '../screen/store';

const LISTS = {
  'needs-you': { key: 'y', label: 'Needs you', icon: icons.shield, color: 'warn' },
  archived: { key: 'A', label: 'Archived chats', icon: icons.archive, color: 'muted' },
} satisfies Record<string, Omit<Command, 'run'>>;

export const leaderKeysTo = (list: keyof typeof LISTS) => `Space, then ${LISTS[list].key}`;

type LeaderOptions = {
  store: ChatStore;
  layout: ChatLayout;
  lists?: () => void;
  archive: Command;
  openActions: () => void;
  alerts: boolean;
  openNotice?: () => void;
  hasAgent: boolean;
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

const sideChatItems = ({ store }: LeaderOptions): Command[] => {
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

const chatItems = ({ store, layout, lists, archive, openActions }: LeaderOptions): Command[] => {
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
      run: openActions,
    },
    { key: 'z', label: 'Focus', icon: icons.search, color: 'secondary', run: toggleFocused },
    archive,
  ];
};

const startItems = (store: ChatStore): Command[] => {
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

const agentItems = (store: ChatStore): Command[] => {
  const { open } = store.getState();

  return [
    { key: 'm', label: 'Model', icon: icons.robot, color: 'purple', run: () => open('model') },
    {
      key: 'T',
      label: 'Thinking level',
      icon: icons.brain,
      color: 'purple',
      run: () => open('thinking'),
    },
  ];
};

const alertItems = ({ store, alerts, openNotice }: LeaderOptions): Command[] => {
  const { setAlerts, open } = store.getState();

  return [
    ...(openNotice
      ? [
          {
            key: 'v',
            label: 'Open the notice',
            icon: icons.shield,
            color: 'primary' as const,
            run: openNotice,
          },
        ]
      : []),
    { ...LISTS['needs-you'], run: () => open('needs-you') },
    {
      key: 'N',
      label: alerts ? 'Turn off alerts' : 'Turn on alerts',
      icon: icons.bolt,
      color: 'info',
      run: () => setAlerts(!alerts),
    },
  ];
};

export const leaderItems = (options: LeaderOptions): Command[] => {
  const { store, layout, hasAgent, leave } = options;
  const { key, newChat, open, write } = store.getState();

  return [
    {
      id: 'palette',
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
    ...alertItems(options),
    ...sideChatItems(options),
    ...(key === undefined ? startItems(store) : chatItems(options)),
    { ...LISTS.archived, run: () => open('archived') },
    ...(hasAgent ? agentItems(store) : []),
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
