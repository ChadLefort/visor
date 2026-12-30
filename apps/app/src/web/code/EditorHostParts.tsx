import type { EditorHost } from '@visor/editor/host';

import { useMacHost } from '~/web/phone-host/phone-host';
import { Markdown } from '~/web/shared/markdown/Markdown';
import { ReviewCommentEditor } from '~/web/shared/review/Comment';
import { sendNowButton } from '~/web/shared/review/send-now';

import { useSendTarget } from './useSendTarget';

export const CommentEditor: EditorHost['CommentEditor'] = ({
  directory,
  sendTo,
  onSendTo,
  onSave,
  onSend,
  onStartChat,
  ...box
}) => {
  const mac = useMacHost();
  const { to, picker } = useSendTarget(directory, sendTo, onSendTo);
  const send = (note: string) => (to ? onSend(note, to.key) : onStartChat(note));

  const buttons = mac
    ? { saveLabel: 'Send', onSave: send }
    : { saveLabel: 'Add to next message', onSave, second: sendNowButton(send) };

  return <ReviewCommentEditor {...box} {...buttons} target={picker} />;
};

export const MarkdownPreview: EditorHost['MarkdownPreview'] = ({ text }) => (
  <Markdown text={text} imagePolicy="none" />
);
