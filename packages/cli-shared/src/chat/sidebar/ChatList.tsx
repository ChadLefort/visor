import { TextAttributes } from '@opentui/core';
import type { ScrollBoxRenderable } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useRef } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useChat, useChatStore } from '../screen/store';
import type { ChatPane } from '../screen/store';
import { scrollbar } from '../window/scrollbar';
import type { ChatGroup } from './chat-groups';
import { ChatRow } from './ChatRow';

type ChatListProps = {
  pane: ChatPane;
  groups: readonly ChatGroup[];
  current?: string;
  empty: string;
};

const NEW = 'new';

const rowId = (pane: ChatPane, key: string) => `${pane}-${key}`;

type ListKeysOptions = {
  pane: ChatPane;
  keys: readonly string[];
  selected?: string;
  box: React.RefObject<ScrollBoxRenderable | null>;
  open: (key: string) => void;
};

const useListKeys = ({ pane, keys, selected, box, open }: ListKeysOptions) => {
  const store = useChatStore();

  usePaneKeys(pane, (event) => {
    const key = keyName(event);
    const at = keys.indexOf(selected ?? '');
    const { select, write, newChat } = store.getState();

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
    else if (key === 'n') newChat();
    else if ((key === 'return' || key === 'o' || key === 'l') && selected) open(selected);
    else return false;

    return true;
  });
};

const NewChatRow = ({ lit, onPress }: { lit: boolean; onPress: () => void }) => {
  const hex = useHex();

  return (
    <text
      id={rowId('sidebar', NEW)}
      fg={lit ? hex.primary : hex.secondary}
      bg={lit ? hex.focusBg : undefined}
      width="100%"
      onMouseUp={press(onPress)}
    >
      {` ${icons.plus}  New chat`}
    </text>
  );
};

export const ChatList = ({ pane, groups, current, empty }: ChatListProps) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const chosen = useChat((state) => state.selected[pane]);
  const focused = useChat((state) => state.pane === pane && !state.overlay);
  const openChat = useChat((state) => state.openChat);
  const newChat = useChat((state) => state.newChat);
  const offersNew = pane === 'sidebar';

  const keys = [
    ...(offersNew ? [NEW] : []),
    ...groups.flatMap(({ items }) => items.map(({ key }) => key)),
  ];

  const selected = keys.find((key) => key === chosen) ?? current ?? keys[0];
  const open = (key: string) => (key === NEW ? newChat() : openChat(key));

  useListKeys({ pane, keys, selected, box, open });

  return (
    <scrollbox
      ref={box}
      flexGrow={1}
      flexShrink={1}
      focusable={false}
      verticalScrollbarOptions={scrollbar(hex)}
    >
      {offersNew && <NewChatRow lit={focused && selected === NEW} onPress={newChat} />}
      {!groups.length && (
        <text fg={hex.muted} paddingX={1}>
          {empty}
        </text>
      )}
      {groups.map(({ id, label, items }, index) => (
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
            <ChatRow
              key={ticket.key}
              id={rowId(pane, ticket.key)}
              ticket={ticket}
              current={ticket.key === current}
              selected={focused && ticket.key === selected}
              why={id === 'needs-you'}
              onOpen={() => open(ticket.key)}
            />
          ))}
        </box>
      ))}
    </scrollbox>
  );
};
