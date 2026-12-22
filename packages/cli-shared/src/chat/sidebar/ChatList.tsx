import { TextAttributes } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import { isChat } from '@visor/shared/chats/ticket';

import { ChatMark, PickedMark } from '../needs/ChatMark';
import { markOf, NeedTitle, needWords } from '../needs/need-words';
import { useChat } from '../screen/store';
import type { ChatGroup } from './chat-groups';
import { headingKey, MORE_NEEDS, NEW_CHAT, stopOf } from './list-rows';
import type { GroupRow, ListedGroup, ListStop } from './list-rows';
import { ListRow } from './ListRow';
import { RunRows } from './RunRows';
import { hasMenu, rowId, useChatList } from './useChatList';

type ChatListProps = {
  groups: readonly ChatGroup[];
  current?: string;
  empty: string;
};

type RowsProps = Pick<ChatListProps, 'current'> & {
  group: ListedGroup;
  selected?: string;
  open: (stop: ListStop) => void;
  menu: (stop: ListStop) => void;
};

type WordRowProps = { id: string; text: string; lit: boolean; color: string; onPress: () => void };

const WordRow = ({ id, text, lit, color, onPress }: WordRowProps) => {
  const hex = useHex();

  return (
    <text
      id={id}
      fg={lit ? hex.primary : color}
      bg={lit ? hex.focusBg : undefined}
      width="100%"
      onMouseUp={press(onPress)}
    >
      {text}
    </text>
  );
};

const RowTitle = ({ need, ticket }: GroupRow) => {
  if (need.kind === 'need') return <NeedTitle need={need.need} />;

  const { key, summary } = need.item;

  return ticket && !isChat(ticket) ? `${key} ${summary}` : summary;
};

const RowMark = ({ need, picked }: { need: GroupRow['need']; picked: readonly string[] }) => {
  if (picked.includes(need.id)) return <PickedMark />;

  return need.kind === 'need' ? markOf(need.need) : <ChatMark ticket={need.item} />;
};

const RowWithRuns = ({ row, ...props }: RowsProps & { row: GroupRow }) => {
  const { group, current, selected, open, menu } = props;
  const picked = useChat((state) => state.picked);
  const { need, ticket, runs, unfolded } = row;
  const { id } = need;
  const stop = stopOf(group, need);
  const chat = (key: string): ListStop => ({ kind: 'chat', key, group });

  return (
    <>
      <ListRow
        id={rowId(id)}
        mark={<RowMark need={need} picked={picked} />}
        title={<RowTitle {...row} />}
        current={id === current}
        selected={id === selected}
        why={group.id === 'needs-you' || group.id === 'snoozed' ? needWords(need) : undefined}
        folded={unfolded ? 0 : runs.length + (ticket?.runs?.length ?? 0)}
        onOpen={() => open(stop)}
        onMenu={hasMenu(stop) ? () => menu(stop) : undefined}
      />
      {ticket && unfolded && (
        <RunRows
          ticket={ticket}
          runs={runs}
          picked={picked}
          current={current}
          selected={selected}
          onOpen={(key) => open(chat(key))}
          onMenu={(key) => menu(chat(key))}
        />
      )}
    </>
  );
};

type HeadingProps = Pick<RowsProps, 'group' | 'selected'> & { onFold: () => void };

const Heading = ({ group, selected, onFold }: HeadingProps) => {
  const hex = useHex();
  const { id, label, count, folded } = group;
  const lit = selected === headingKey(id);
  const color = id === 'needs-you' ? hex.warn : hex.muted;

  return (
    <text
      id={rowId(headingKey(id))}
      fg={lit ? hex.primary : color}
      bg={lit ? hex.focusBg : undefined}
      attributes={TextAttributes.BOLD}
      paddingX={1}
      width="100%"
      flexShrink={0}
      wrapMode="none"
      onMouseUp={press(onFold)}
    >
      {label}
      <span fg={hex.muted}>{`  ${count}${folded ? ` ${icons.more}` : ''}`}</span>
    </text>
  );
};

export const ChatList = ({ empty, ...list }: ChatListProps) => {
  const { groups, current } = list;
  const hex = useHex();
  const { box, listed, selected, open, menu, fold } = useChatList(list);

  return (
    <scrollbox
      ref={box}
      flexGrow={1}
      flexShrink={1}
      focusable={false}
      verticalScrollbarOptions={scrollbar(hex)}
    >
      <WordRow
        id={rowId(NEW_CHAT.key)}
        text={` ${icons.plus}  New chat`}
        lit={selected === NEW_CHAT.key}
        color={hex.secondary}
        onPress={() => open(NEW_CHAT)}
      />
      {!groups.length && (
        <text fg={hex.muted} paddingX={1}>
          {empty}
        </text>
      )}
      {listed.map((group) => (
        <box key={group.id} flexDirection="column" flexShrink={0} marginTop={1}>
          <Heading {...{ group, selected }} onFold={() => fold(group)} />
          {group.rows.map((row) => (
            <RowWithRuns
              key={row.need.id}
              row={row}
              {...{ group, current, selected, open, menu }}
            />
          ))}
          {group.more && (
            <WordRow
              id={rowId(MORE_NEEDS.key)}
              text={`    ${group.more}`}
              lit={selected === MORE_NEEDS.key}
              color={hex.secondary}
              onPress={() => open(MORE_NEEDS)}
            />
          )}
        </box>
      ))}
    </scrollbox>
  );
};
