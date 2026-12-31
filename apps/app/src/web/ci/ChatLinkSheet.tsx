import type { Ticket } from '@visor/shared/chats/ticket';
import type { FC } from 'react';

import { LinkSheet } from '~/web/link-picker/LinkPicker';
import { useChatPlanningLinks } from '~/web/planning/chat-planning-links';

import { useChatLinkChanges } from './chat-links';
import { useChatLinkPicker } from './useChatLinkPicker';

type ChatLinkSheetProps = {
  ticket: Ticket;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

export const ChatLinkSheet: FC<ChatLinkSheetProps> = ({ ticket: reported, ...open }) => {
  const links = useChatLinkChanges(reported);
  const planning = useChatPlanningLinks(reported.key);

  return <LinkSheet {...open} {...useChatLinkPicker({ ticket: links.ticket, links, planning })} />;
};
