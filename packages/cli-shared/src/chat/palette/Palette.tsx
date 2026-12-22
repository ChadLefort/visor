import type { Command } from '@visor/cli-shared/navigation/moves';
import { matching } from '@visor/cli-shared/popup/matching';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { conversationWords } from '@visor/shared/chats/archive';
import { itemNeed } from '@visor/shared/needs-you/listed-needs';
import { shownStatus } from '@visor/shared/needs-you/needs-you-dismissals';
import { projectEntry } from '@visor/shared/palette/palette-entries';
import { useState } from 'react';

import { useProjects } from '../backend/live';
import { useChatActions } from '../chat-actions/useChatActions';
import { movedTo } from '../drafts/setup';
import { markOf, NeedMark, needWords } from '../needs/need-words';
import { useDismissals } from '../needs/useDismissals';
import { useOpenNeed } from '../needs/useOpenNeed';
import { useChat } from '../screen/store';
import type { ChatGroup } from '../sidebar/chat-groups';
import { ChatMark } from '../sidebar/ChatMark';
import { clip } from '../window/clip';
import { useFoundRows } from './useFoundRows';

const DETAIL_SHOWN = 26;

type Row = ChatGroup['rows'][number];

const useGroupItems = () => {
  const openChat = useChat((state) => state.openChat);
  const openNeed = useOpenNeed();
  const names = new Map(useProjects().map(({ path, name }) => [path, name]));

  const itemOf = (group: ChatGroup, row: Row): PickerItem => {
    const shared = {
      id: row.id,
      detail: clip(needWords(row), DETAIL_SHOWN),
      group: group.label,
      run: group.id === 'needs-you' ? () => openNeed(row) : () => openChat(row.id),
    };

    if (row.kind === 'need') {
      const { action, title, label } = row.need;

      return { ...shared, label: `${action} ${title}`, mark: markOf(row.need), also: label };
    }

    return {
      ...shared,
      label: row.item.summary,
      mark: <ChatMark ticket={row.item} />,
      also: conversationWords(row.item, (path) => names.get(path)).join(' '),
    };
  };

  return (groups: readonly ChatGroup[]) =>
    groups.flatMap((group) =>
      group.rows.flatMap((row) => [
        itemOf(group, row),
        ...(group.runs.get(row.id) ?? []).map((run) => ({
          ...itemOf(group, itemNeed(run)),
          label: `└ ${run.summary}`,
          run: () => openChat(run.key),
        })),
      ]),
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

type GroupsProps = { groups: readonly ChatGroup[] };

type PaletteProps = GroupsProps & { commands: readonly Command[] };

const useCommandRows = ({ groups, commands }: PaletteProps) => {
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
  const itemsOf = useGroupItems();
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

export const Palette = ({ groups, commands }: PaletteProps) => {
  const [query, setQuery] = useState('');
  const chats = useGroupItems()(groups);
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
      typing={{ icon: icons.search, placeholder: 'Search', onText: setQuery }}
      items={items}
      empty={searching ? 'Searching...' : 'Nothing matches.'}
    />
  );
};
