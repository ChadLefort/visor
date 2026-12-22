import type { Command } from '@visor/cli-shared/navigation/moves';
import { matching } from '@visor/cli-shared/popup/matching';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { shownStatus } from '@visor/shared/needs-you/needs-you-dismissals';
import { projectEntry } from '@visor/shared/palette/palette-entries';
import { useState } from 'react';

import { useProjects } from '../backend/live';
import { useChatActions } from '../chat-actions/useChatActions';
import { movedTo } from '../drafts/setup';
import { NeedMark } from '../needs/need-words';
import { useDismissals } from '../needs/useDismissals';
import { useOpenNeed } from '../needs/useOpenNeed';
import { useChat } from '../screen/store';
import type { ChatGroup } from '../sidebar/chat-groups';
import { useFoundRows } from './useFoundRows';
import { useGroupItems } from './useGroupItems';

const useChatItems = () => {
  const openChat = useChat((state) => state.openChat);
  const openNeed = useOpenNeed();

  return useGroupItems({ openChat, openNeed });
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

type GroupsProps = { groups: readonly ChatGroup[] };

type CommandRowsOptions = GroupsProps & { commands: readonly Command[] };

const useCommandRows = ({ groups, commands }: CommandRowsOptions) => {
  const hex = useHex();
  const open = useChat((state) => state.open);
  const key = useChat((state) => state.key);
  const actions = useChatActions(key, groups, open);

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
      .filter(({ id }) => id !== 'palette')
      .map((command): PickerItem => ({
        ...row(command),
        id: `command-${command.key}`,
        detail: `space ${command.key}`,
        group: 'Commands',
      })),
  ];
};

export const NeedsPicker = ({ groups }: GroupsProps) => {
  const itemsOf = useChatItems();
  const { dismissed, restore } = useDismissals();

  return (
    <Picker
      title="Needs you"
      wide
      items={[
        ...itemsOf(groups.filter(({ id }) => id === 'needs-you')),
        ...dismissed.map((need) => ({
          id: need.key,
          label: `${need.lead} ${need.title}`,
          detail: `${shownStatus(need)}, enter restores`,
          group: 'Dismissed',
          mark: <NeedMark mark={need.mark} />,
          run: () => restore(need.key),
        })),
      ]}
      empty="Nothing needs you right now."
    />
  );
};

type PaletteProps = CommandRowsOptions & { searching: boolean };

export const Palette = ({ groups, commands, searching: startsSearching }: PaletteProps) => {
  const [query, setQuery] = useState('');
  const chats = useChatItems()(groups);
  const projects = useProjectRows();
  const actions = useCommandRows({ groups, commands });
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
      searching={startsSearching}
      search={{ onText: setQuery }}
      items={items}
      empty={searching ? 'Searching...' : 'Nothing matches.'}
    />
  );
};
