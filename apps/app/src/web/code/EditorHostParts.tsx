import type { EditorHost } from '@visor/editor/host';
import { useState } from 'react';
import type { ComponentProps } from 'react';

import { Markdown } from '~/web/shared/markdown/Markdown';
import { ReviewCommentEditor } from '~/web/shared/review/Comment';
import { NEW_SIDE_CHAT } from '~/web/side-chats/side-chat';

import { rememberConversation, useConversationsIn } from './ask-agent';
import { SendTarget } from './ConversationPicker';

export const CommentEditor: EditorHost['CommentEditor'] = ({
  directory,
  onSend,
  onStartChat,
  ...box
}) => {
  const conversations = useConversationsIn(directory);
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

          if (key !== NEW_SIDE_CHAT) rememberConversation(directory, key);
        }}
      />
    ),
  };

  return <ReviewCommentEditor {...box} saveLabel="Add to next message" compact send={send} />;
};

export const MarkdownPreview: EditorHost['MarkdownPreview'] = ({ text }) => (
  <Markdown text={text} imagePolicy="none" />
);
