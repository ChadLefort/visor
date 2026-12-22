import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { needsOwner } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { statusLine, waitingWords } from '@visor/shared/needs-you/needs-you-words';
import { snoozeTimeLabel } from '@visor/shared/notifications/snooze-options';
import { projectEntry } from '@visor/shared/palette/palette-entries';
import { useState } from 'react';

import { useProjects } from '../backend/live';
import { useChatActions } from '../chat-actions/useChatActions';
import type { Command } from '../keys/moves';
import { useChat } from '../screen/store';
import { groupChats } from '../sidebar/chat-groups';
import type { ChatGroup } from '../sidebar/chat-groups';
import { ChatMark } from '../sidebar/ChatRow';
import { movedTo } from '../start/setup';
import { clip } from '../window/clip';
import { matching } from './matching';
import { Picker } from './Picker';
import type { PickerItem } from './Picker';
import { useFoundRows } from './useFoundRows';

const DETAIL_SHOWN = 26;

const chatDetail = (ticket: Ticket) => {
  if (ticket.snoozedUntil) return snoozeTimeLabel(new Date(ticket.snoozedUntil));

  return needsOwner(ticket) ? waitingWords(ticket) : statusLine(ticket);
};

const useChatRows = (groups: readonly ChatGroup[]) => {
  const openChat = useChat((state) => state.openChat);

  return groups.flatMap((group) =>
    groupChats([group]).map((ticket): PickerItem => ({
      id: ticket.key,
      label: ticket.runOf ? `└ ${ticket.summary}` : ticket.summary,
      detail: clip(chatDetail(ticket), DETAIL_SHOWN),
      group: group.label,
      mark: <ChatMark ticket={ticket} />,
      also: `${ticket.key} ${ticket.branch ?? ''}`,
      run: () => openChat(ticket.key),
    })),
  );
};

const useProjectRows = () => {
  const hex = useHex();
  const newChat = useChat((state) => state.newChat);
  const changeSetup = useChat((state) => state.changeSetup);

  return useProjects().map((project): PickerItem => ({
    ...projectEntry(project),
    group: 'Projects',
    mark: <span fg={hex.blue}>{icons.folder}</span>,
    run: () => {
      changeSetup((setup) => movedTo(setup, { project, place: { kind: 'folder' } }));
      newChat();
    },
  }));
};

const useCommandRows = (commands: readonly Command[]) => {
  const hex = useHex();
  const open = useChat((state) => state.open);

  const actions = useChatActions(
    useChat((state) => state.key),
    open,
  );

  const listed = new Set(commands.map(({ id }) => id));

  const row = ({ label, icon, color, run }: Command) => ({
    label,
    mark: <span fg={hex[color]}>{icon}</span>,
    run,
  });

  return [
    ...actions
      .filter(({ id }) => !listed.has(id))
      .map((action): PickerItem => ({
        ...row(action),
        id: `action-${action.id}`,
        group: 'Chat actions',
      })),
    ...commands
      .filter(({ key }) => key !== 'o')
      .map((command): PickerItem => ({
        ...row(command),
        id: `command-${command.key}`,
        detail: `space ${command.key}`,
        group: 'Commands',
      })),
  ];
};

type GroupsProps = { groups: readonly ChatGroup[] };

export const NeedsYou = ({ groups }: GroupsProps) => (
  <Picker title="Needs you" wide items={useChatRows(groups)} empty="Nothing needs you right now." />
);

type PaletteProps = GroupsProps & { commands: readonly Command[] };

export const Palette = ({ groups, commands }: PaletteProps) => {
  const [query, setQuery] = useState('');
  const chats = useChatRows(groups);
  const projects = useProjectRows();
  const actions = useCommandRows(commands);
  const { archived, elsewhere, searching } = useFoundRows(query);

  const items = query.trim()
    ? [
        ...matching(chats, query),
        ...archived,
        ...matching([...projects, ...actions], query),
        ...elsewhere,
      ]
    : [...chats, ...actions, ...projects];

  return (
    <Picker
      title="Go to"
      about="Switch chats, find work or run a command"
      wide
      typing={{ icon: icons.search, placeholder: 'Search', onText: setQuery }}
      items={items}
      empty={searching ? 'Searching...' : 'Nothing matches.'}
    />
  );
};
