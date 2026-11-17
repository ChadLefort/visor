import type { Ticket } from '@visor/shared/types';
import { Button, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { Plus } from 'lucide-react';
import { type FC } from 'react';

import { ConversationList } from '@/web/conversation-list/ConversationList';
import { emptyListText } from '@/web/pins/hooks';
import { useSectionFold } from '@/web/preferences/useSectionFold';
import { LIST_HEADING } from '@/web/shell/sidebar-headings';
import { SidebarHeading } from '@/web/shell/SidebarHeading';

import { ChatItem } from './ChatItem';
import { useStartNewChat } from './hooks';

type ChatListProps = {
  chats: Ticket[];
  /** How many chats show in Pinned instead. */
  pinned?: number;
  selected: string;
  onSelect: (key: string) => void;
};

const NewChatAction: FC = () => {
  const startNew = useStartNewChat();

  return (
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
  );
};

export const ChatList: FC<ChatListProps> = ({ chats, pinned = 0, selected, onSelect }) => {
  const general = chats
    .filter((chat) => !chat.repository)
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const fold = useSectionFold('chatsCollapsed');

  return (
    <>
      <SidebarHeading
        label={LIST_HEADING.chats}
        count={general.length}
        fold={fold}
        actions={<NewChatAction />}
      />
      <div id={fold.listId} className="ticket-section" hidden={fold.collapsed}>
        <ConversationList
          className="ticket-list"
          aria-label="Chats"
          selected={selected}
          renderEmptyState={() => (
            <p className="sidebar-empty">{emptyListText('chats', false, pinned)}</p>
          )}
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
