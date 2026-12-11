import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { FC } from 'react';

import { ChatItem } from '~/web/chats/ChatItem';
import { TicketItem } from '~/web/tickets/TicketItem';

type SectionItemProps = { item: Ticket; selected: string; onSelect: (key: string) => void };

export const SectionItem: FC<SectionItemProps> = ({ item, selected, onSelect }) =>
  isChat(item) ? (
    <ChatItem chat={item} selected={selected === item.key} onSelect={onSelect} />
  ) : (
    <TicketItem ticket={item} selected={selected === item.key} onSelect={onSelect} />
  );
