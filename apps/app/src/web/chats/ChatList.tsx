import type { Ticket } from '@visor/shared/chats/ticket';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { Plus } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { ConversationList } from '~/web/conversation-list/ConversationList';
import { emptyListText } from '~/web/pins/hooks';
import { useSectionFold } from '~/web/preferences/useSectionFold';
import { SectionToggle } from '~/web/shared/SectionToggle';

import { ChatItem } from './ChatItem';
import { useStartNewChat } from './hooks';

type ChatListProps = {
  chats: Ticket[];
  pinned?: number;
  selected: string;
  onSelect: (key: string) => void;
};

type ChatsHeadingProps = {
  count: number;
  collapsed: boolean;
  listId: string;
  onToggle: () => void;
};

const ChatsHeading: FC<ChatsHeadingProps> = ({ count, collapsed, listId, onToggle }) => {
  const startNew = useStartNewChat();

  return (
    <div className="ticket-heading" data-list-heading>
      <SectionToggle
        label="Recent"
        count={count}
        collapsed={collapsed}
        controls={listId}
        onToggle={onToggle}
      />
      <div className="ticket-heading-actions" data-list-actions>
        <TooltipTrigger>
          <Button
            className="sidebar-toggle ticket-refresh"
            aria-label="New chat"
            onPress={() => startNew()}
          >
            <Plus size={18} />
          </Button>
          <Tooltip placement="bottom">New chat</Tooltip>
        </TooltipTrigger>
      </div>
    </div>
  );
};

export const ChatList: FC<ChatListProps> = ({ chats, pinned = 0, selected, onSelect }) => {
  const general = chats
    .filter((chat) => !chat.repository)
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const { collapsed, listId, onToggle } = useSectionFold('chatsCollapsed');

  return (
    <>
      <ChatsHeading
        count={general.length}
        collapsed={collapsed}
        listId={listId}
        onToggle={onToggle}
      />
      <div id={listId} className="ticket-section" hidden={collapsed}>
        <ConversationList
          className="ticket-list"
          aria-label="Chats"
          selected={selected}
          renderEmptyState={() => <p className="sidebar-empty">{emptyListText('chats', pinned)}</p>}
        >
          {general.map((chat) => (
            <ChatItem
              key={chat.key}
              chat={chat}
              selected={selected === chat.key}
              onSelect={onSelect}
            />
          ))}
        </ConversationList>
      </div>
    </>
  );
};
