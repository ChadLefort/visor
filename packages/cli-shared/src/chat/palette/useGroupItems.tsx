import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { conversationWords } from '@visor/shared/chats/archive';
import { itemNeed } from '@visor/shared/needs-you/listed-needs';

import { useProjects } from '../backend/live';
import { ChatMark } from '../needs/ChatMark';
import { markOf, needWords } from '../needs/need-words';
import type { ChatGroup } from '../sidebar/chat-groups';
import { clip } from '../window/clip';

const DETAIL_SHOWN = 26;

type Row = ChatGroup['rows'][number];

type Opens = { openChat: (key: string) => void; openNeed: (need: Row) => void };

export const useGroupItems = ({ openChat, openNeed }: Opens) => {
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
