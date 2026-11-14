import type { EditorHost } from '@visor/editor/host';
import { type ComponentProps, useState } from 'react';

import { Markdown } from '@/web/shared/markdown/Markdown';
import { ReviewCommentEditor } from '@/web/shared/review/Comment';
import { NEW_SIDE_CHAT } from '@/web/side-chats/side-chat';

import { rememberConversation, useConversationsIn } from './ask-agent';
import { SendTarget } from './ConversationPicker';

// Send now goes to a conversation in this folder, or starts a side chat with the comment.
export const CommentEditor: EditorHost['CommentEditor'] = ({
  folder,
  onSend,
  onStartChat,
  ...box
}) => {
  const conversations = useConversationsIn(folder);
  const [chosen, setChosen] = useState<string>();

  const target =
    chosen === NEW_SIDE_CHAT
      ? undefined
      : (conversations.find(({ key }) => key === chosen) ?? conversations[0]);

  const send: ComponentProps<typeof ReviewCommentEditor>['send'] = {
    label: 'Send now',
    onSend: (note) => (target ? onSend(note, target.key) : onStartChat(note)),
    target: (
      <SendTarget
        conversations={conversations}
        chosen={target?.key ?? NEW_SIDE_CHAT}
        onChoose={(key) => {
          setChosen(key);

          if (key !== NEW_SIDE_CHAT) rememberConversation(folder, key);
        }}
      />
    ),
  };

  return <ReviewCommentEditor {...box} saveLabel="Add to next message" compact send={send} />;
};

export const MarkdownPreview: EditorHost['MarkdownPreview'] = ({ text }) => (
  <Markdown text={text} imagePolicy="none" />
);
