import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { FC } from 'react';

import { MessageItem } from '@/web/conversation/messages/MessageItem';
import { WorkingMessage } from '@/web/conversation/WorkingMessage';

type NewChatStartingProps = { content: string; images: ImageAttachment[]; since: number };

// The first message as the chat will show it, and the turn starting, while Visor creates the chat.
export const NewChatStarting: FC<NewChatStartingProps> = ({ content, images, since }) => (
  <div className="new-chat-starting">
    <h1 id="new-chat-title" className="sr-only">
      Starting the chat
    </h1>
    <div className="timeline-content">
      <MessageItem message={{ id: 'first', role: 'user', text: content, images }} />
      <WorkingMessage activity={{ id: 'starting', since: new Date(since).toISOString() }} />
    </div>
  </div>
);
