import type { Ticket } from '@visor/shared/chats/ticket';
import type { FC } from 'react';

import { RowStatus } from '~/web/conversation-list/RowStatus';
import { waitingOn } from '~/web/conversation-list/waiting-on';

export const ChatStatus: FC<{ chat: Ticket }> = ({ chat }) => {
  if (chat.status === 'running') return <RowStatus item={chat} status="running" label="Working" />;

  const waiting = waitingOn(chat);

  if (waiting) return <RowStatus item={chat} status="waiting" label={waiting} />;

  if (chat.unseenCompletion) return <RowStatus item={chat} status="completed" label="Finished" />;

  return <RowStatus item={chat} />;
};
