import { useState } from 'react';

import { NEW_SIDE_CHAT } from '~/web/side-chats/side-chat';

import { rememberConversation, useConversationsIn } from './ask-agent';
import { SendTarget } from './ConversationPicker';

export const useSendTarget = (directory: string, own?: string, onPick?: (key: string) => void) => {
  const conversations = useConversationsIn(directory);
  const [picked, setPicked] = useState(own);

  const to =
    picked === NEW_SIDE_CHAT
      ? undefined
      : (conversations.find(({ key }) => key === picked) ?? conversations[0]);

  const picker = (
    <SendTarget
      conversations={conversations}
      chosen={to?.key ?? NEW_SIDE_CHAT}
      onChoose={(key) => {
        setPicked(key);
        onPick?.(key);

        if (key !== NEW_SIDE_CHAT) rememberConversation(directory, key);
      }}
    />
  );

  return { to, picker };
};
