import { TextAttributes } from '@opentui/core';
import type { ScrollBoxRenderable } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { needsOwner } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { statusLine, waitingWords } from '@visor/shared/needs-you/needs-you-words';
import { snoozeTimeLabel } from '@visor/shared/notifications/snooze-options';
import { useRef } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneMoves } from '../keys/keys';
import { leaderMove, pressMove, STEPS, writeMove } from '../keys/moves';
import type { PaneMove } from '../keys/moves';
import { useChat, useChatStore } from '../screen/store';
import type { ChatPane, ChatState } from '../screen/store';
import { scrollbar } from '../window/scrollbar';
import { showsRuns } from './chat-groups';
import type { ChatGroup } from './chat-groups';
import { ChatRow } from './ChatRow';
import { RunRows } from './RunRows';

const NEW_CHAT_ROW = 'new';

type ChatListProps = {
  pane: ChatPane;
  groups: readonly ChatGroup[];
  current?: string;
  empty: string;
};

const whyListed = (id: ChatGroup['id'], ticket: Ticket) => {
  if (ticket.snoozedUntil) return snoozeTimeLabel(new Date(ticket.snoozedUntil));

  if (id !== 'needs-you') return undefined;

  return (needsOwner(ticket) ? waitingWords(ticket) : statusLine(ticket)).replaceAll(/\s+/g, ' ');
};

const rowId = (pane: ChatPane, key: string) => `${pane}-${key}`;

type ListKeysOptions = {
  pane: ChatPane;
  keys: readonly string[];
  selectedIn: (state: Pick<ChatState, 'selected'>) => string | undefined;
  box: React.RefObject<ScrollBoxRenderable | null>;
  open: (key: string) => void;
  menu: (key: string) => void;
};

const useListKeys = ({ pane, keys, selectedIn, box, open, menu }: ListKeysOptions) => {
  const store = useChatStore();

  const movesNow = (state: ChatState): PaneMove[] => {
    const selected = selectedIn(state);

    return [
      STEPS,
      ...(selected ? [{ key: 'enter', label: 'Open', run: () => open(selected) }] : []),
      ...(selected && selected !== NEW_CHAT_ROW
        ? [{ key: 'r', label: 'Actions', run: () => menu(selected) }]
        : []),
      leaderMove(state),
      writeMove(state),
      { key: 'n', run: state.newChat },
    ];
  };

  usePaneMoves(pane, movesNow, (event) => {
    const key = keyName(event);
    const state = store.getState();
    const { select, write } = state;
    const at = keys.indexOf(selectedIn(state) ?? '');

    if (key === 'o' || key === 'l') return pressMove(movesNow(state), 'enter');

    const move = (to: number) => {
      const next = keys[Math.min(keys.length - 1, Math.max(0, to))];

      if (!next) return;

      select(pane, next);
      box.current?.scrollChildIntoView(rowId(pane, next));
    };

    if (key === 'j' || key === 'down') {
      if (pane !== 'sidebar' && at === keys.length - 1) write();
      else move(at + 1);
    } else if (key === 'k' || key === 'up') move(at - 1);
    else if (key === 'g') move(0);
    else if (key === 'G') move(keys.length - 1);
    else return false;

    return true;
  });
};

const NewChatRow = ({ lit, onPress }: { lit: boolean; onPress: () => void }) => {
  const hex = useHex();

  return (
    <text
      id={rowId('sidebar', NEW_CHAT_ROW)}
      fg={lit ? hex.primary : hex.secondary}
      bg={lit ? hex.focusBg : undefined}
      width="100%"
      onMouseUp={press(onPress)}
    >
      {` ${icons.plus}  New chat`}
    </text>
  );
};

type ChatWithRunsProps = Pick<ChatListProps, 'pane' | 'current'> & {
  ticket: Ticket;
  under: readonly Ticket[];
  unfolded: boolean;
  selected?: string;
  why?: string;
  onOpen: (key: string) => void;
  onMenu: (key: string) => void;
};

const ChatWithRuns = ({
  pane,
  ticket,
  under,
  unfolded,
  current,
  selected,
  why,
  onOpen,
  onMenu,
}: ChatWithRunsProps) => (
  <>
    <ChatRow
      id={rowId(pane, ticket.key)}
      ticket={ticket}
      current={ticket.key === current}
      selected={ticket.key === selected}
      why={why}
      folded={unfolded ? 0 : under.length + (ticket.runs?.length ?? 0)}
      onOpen={() => onOpen(ticket.key)}
      onMenu={() => onMenu(ticket.key)}
    />
    {unfolded && (
      <RunRows
        ticket={ticket}
        runs={under}
        current={current}
        selected={selected}
        rowId={(key) => rowId(pane, key)}
        onOpen={onOpen}
        onMenu={onMenu}
      />
    )}
  </>
);

const useChatRows = ({ pane, groups, current }: Omit<ChatListProps, 'empty'>) => {
  const box = useRef<ScrollBoxRenderable>(null);
  const openChat = useChat((state) => state.openChat);
  const newChat = useChat((state) => state.newChat);
  const showOverlay = useChat((state) => state.open);
  const offersNew = pane === 'sidebar';

  const runsUnder = (ticket: Ticket, runs: ChatGroup['runs']) => {
    const under = runs.get(ticket.key) ?? [];

    return { under, unfolded: offersNew && showsRuns(ticket, under, current) };
  };

  const keys = [
    ...(offersNew ? [NEW_CHAT_ROW] : []),
    ...groups.flatMap(({ items, runs }) =>
      items.flatMap((ticket) => {
        const { under, unfolded } = runsUnder(ticket, runs);

        return [ticket.key, ...(unfolded ? under.map(({ key }) => key) : [])];
      }),
    ),
  ];

  const selectedIn = ({ selected: chosen }: Pick<ChatState, 'selected'>) =>
    keys.find((key) => key === chosen[pane]) ?? current ?? keys[0];

  const selected = useChat(selectedIn);
  const open = (key: string) => (key === NEW_CHAT_ROW ? newChat() : openChat(key));

  const menu = (key: string) => showOverlay('chat-actions', key);

  useListKeys({ pane, keys, selectedIn, box, open, menu });

  return { box, offersNew, runsUnder, selected, open, menu };
};

export const ChatList = ({ empty, ...list }: ChatListProps) => {
  const { pane, groups, current } = list;
  const hex = useHex();
  const focused = useChat((state) => state.pane === pane && !state.overlay);
  const { box, offersNew, runsUnder, selected, open, menu } = useChatRows(list);

  return (
    <scrollbox
      ref={box}
      flexGrow={1}
      flexShrink={1}
      focusable={false}
      verticalScrollbarOptions={scrollbar(hex)}
    >
      {offersNew && (
        <NewChatRow lit={focused && selected === NEW_CHAT_ROW} onPress={() => open(NEW_CHAT_ROW)} />
      )}
      {!groups.length && (
        <text fg={hex.muted} paddingX={1}>
          {empty}
        </text>
      )}
      {groups.map(({ id, label, items, runs }, index) => (
        <box key={id} flexDirection="column" flexShrink={0} marginTop={index || offersNew ? 1 : 0}>
          <text
            fg={id === 'needs-you' ? hex.warn : hex.muted}
            attributes={TextAttributes.BOLD}
            paddingX={1}
          >
            {label}
            <span fg={hex.muted}>{`  ${items.length}`}</span>
          </text>
          {items.map((ticket) => (
            <ChatWithRuns
              key={ticket.key}
              ticket={ticket}
              {...runsUnder(ticket, runs)}
              pane={pane}
              current={current}
              selected={focused ? selected : undefined}
              why={whyListed(id, ticket)}
              onOpen={open}
              onMenu={menu}
            />
          ))}
        </box>
      ))}
    </scrollbox>
  );
};
