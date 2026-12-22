import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { FC } from 'react';

import { MessageItem } from '~/web/conversation/messages/MessageItem';
import { WorkingMessage } from '~/web/conversation/WorkingMessage';
import { VmSetup } from '~/web/vms/VmNotice';

type NewChatStartingProps = {
  content: string;
  images: ImageAttachment[];
  since: number;
  vmSetup?: string;
};

export const NewChatStarting: FC<NewChatStartingProps> = ({ content, images, since, vmSetup }) => (
  <div className="new-chat-starting">
    <h1 id="new-chat-title" className="sr-only">
      Starting the chat
    </h1>
    <div className="timeline-content">
      <MessageItem message={{ id: 'first', role: 'user', text: content, images }} />
      <WorkingMessage activity={{ id: 'starting', since: new Date(since).toISOString() }} />
      {vmSetup && <VmSetup setupKey={vmSetup} />}
    </div>
  </div>
);
