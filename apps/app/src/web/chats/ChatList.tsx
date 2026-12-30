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
  hidden: number;
  selected: string;
  onSelect: (key: string) => void;
};

type ChatsHeadingProps = ReturnType<typeof useSectionFold> & { count: number };

const ChatsHeading: FC<ChatsHeadingProps> = ({ count, ...fold }) => {
  const startNew = useStartNewChat();

  return (
    <div className="ticket-heading" data-list-heading>
      <SectionToggle label="Chats" count={count} {...fold} />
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

export const ChatList: FC<ChatListProps> = ({ chats, hidden, selected, onSelect }) => {
  const fold = useSectionFold('chatsCollapsed');

  return (
    <>
      <ChatsHeading count={chats.length} {...fold} />
      <div id={fold.listId} className="ticket-section" hidden={fold.collapsed}>
        <ConversationList
          className="ticket-list"
          aria-label="Chats"
          selected={selected}
          renderEmptyState={() => <p className="sidebar-empty">{emptyListText('chats', hidden)}</p>}
        >
          {chats.map((chat) => (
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
