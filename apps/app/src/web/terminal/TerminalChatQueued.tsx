import { useMutation } from '@tanstack/react-query';
import type { TerminalChatQueued as Queued } from '@visor/shared/terminal/terminal-chat';
import { toast } from '@visor/ui/toasts/toast';
import { Clock3, SendHorizontal } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { pendingText } from '~/web/conversation/pending-text';

import { sendTerminalQueuedNow } from './api';

type TerminalChatQueuedProps = {
  terminalId: string;
  queued: Queued[];
  name: string;
  canSendNow: boolean;
};

export const TerminalChatQueued: FC<TerminalChatQueuedProps> = ({
  terminalId,
  queued,
  name,
  canSendNow,
}) => {
  const one = queued.length === 1;
  const them = one ? 'it' : 'them';

  const caption = queued.every(({ sending }) => sending)
    ? `Sending to ${name}`
    : queued.every(({ handedBack }) => handedBack)
      ? `Not sent yet. Back in ${name}'s input box, so ${one ? 'it goes' : 'they go'} with your next message.`
      : `Queued until ${name} takes ${them}`;

  // oxlint-disable-next-line react-doctor/query-mutation-missing-invalidation -- The chat stream drops what the agent takes.
  const sendNow = useMutation({
    retry: false,
    mutationFn: () => sendTerminalQueuedNow(terminalId),
    onError: (error) => toast.error("Couldn't send it now", { error }),
  });

  return (
    <section className="pending-messages" aria-label={`Messages waiting for ${name}`}>
      <div className="pending-header">
        <p className="pending-caption">
          <Clock3 size={15} />
          {caption}
        </p>
        {canSendNow && (
          <Button
            className="button button-quiet pending-cancel"
            aria-description={`Have ${name} take what is queued now`}
            isDisabled={sendNow.isPending}
            onPress={() => sendNow.mutate()}
          >
            <SendHorizontal size={15} className="send-now-icon" aria-hidden="true" />
            Send now
          </Button>
        )}
      </div>
      <ul>
        {queued.map((message) => (
          <li key={message.id} className="pending-message">
            <span className="pending-message-text">{pendingText(message)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
};
