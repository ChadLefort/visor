import { TextAttributes } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { isChat } from '@visor/shared/chats/ticket';

import { markOf, NeedTitle, needWords } from '../needs/need-words';
import { useChat } from '../screen/store';
import type { ChatPane } from '../screen/store';
import { scrollbar } from '../window/scrollbar';
import type { ChatGroup } from './chat-groups';
import { ChatMark, PickedMark } from './ChatMark';
import { headingKey, MORE_NEEDS, NEW_CHAT, stopOf } from './list-rows';
import type { GroupRow, ListedGroup, ListStop } from './list-rows';
import { ListRow } from './ListRow';
import { RunRows } from './RunRows';
import { hasMenu, rowId, useChatList } from './useChatList';

type ChatListProps = {
  pane: ChatPane;
  groups: readonly ChatGroup[];
  current?: string;
  empty: string;
};

type RowsProps = Pick<ChatListProps, 'pane' | 'current'> & {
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
  const { pane, group, current, selected, open, menu } = props;
  const picked = useChat((state) => state.picked);
  const { need, ticket, runs, unfolded } = row;
  const { id } = need;
  const stop = stopOf(group, need);
  const chat = (key: string): ListStop => ({ kind: 'chat', key, group });

  return (
    <>
      <ListRow
        id={rowId(pane, id)}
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
          rowId={(key) => rowId(pane, key)}
          onOpen={(key) => open(chat(key))}
          onMenu={(key) => menu(chat(key))}
        />
      )}
    </>
  );
};

type HeadingProps = Pick<RowsProps, 'pane' | 'group' | 'selected'> & { onFold?: () => void };

const Heading = ({ pane, group, selected, onFold }: HeadingProps) => {
  const hex = useHex();
  const { id, label, count, folded } = group;
  const lit = selected === headingKey(id);
  const color = id === 'needs-you' ? hex.warn : hex.muted;

  return (
    <text
      id={rowId(pane, headingKey(id))}
      fg={lit ? hex.primary : color}
      bg={lit ? hex.focusBg : undefined}
      attributes={TextAttributes.BOLD}
      paddingX={1}
      width="100%"
      flexShrink={0}
      wrapMode="none"
      onMouseUp={onFold && press(onFold)}
    >
      {label}
      <span fg={hex.muted}>{`  ${count}${folded ? ` ${icons.more}` : ''}`}</span>
    </text>
  );
};

export const ChatList = ({ empty, ...list }: ChatListProps) => {
  const { pane, groups, current } = list;
  const hex = useHex();
  const { box, listed, selected, inSidebar, open, menu, fold } = useChatList(list);

  return (
    <scrollbox
      ref={box}
      flexGrow={1}
      flexShrink={1}
      focusable={false}
      verticalScrollbarOptions={scrollbar(hex)}
    >
      {inSidebar && (
        <WordRow
          id={rowId(pane, NEW_CHAT.key)}
          text={` ${icons.plus}  New chat`}
          lit={selected === NEW_CHAT.key}
          color={hex.secondary}
          onPress={() => open(NEW_CHAT)}
        />
      )}
      {!groups.length && (
        <text fg={hex.muted} paddingX={1}>
          {empty}
        </text>
      )}
      {listed.map((group, index) => (
        <box
          key={group.id}
          flexDirection="column"
          flexShrink={0}
          marginTop={index || inSidebar ? 1 : 0}
        >
          <Heading
            {...{ pane, group, selected }}
            onFold={inSidebar ? () => fold(group) : undefined}
          />
          {group.rows.map((row) => (
            <RowWithRuns
              key={row.need.id}
              row={row}
              {...{ pane, group, current, selected, open, menu }}
            />
          ))}
          {group.more && (
            <WordRow
              id={rowId(pane, MORE_NEEDS.key)}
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
