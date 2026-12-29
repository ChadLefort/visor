import type { Ticket } from '@visor/shared/chats/ticket';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { useMessageSides } from '~/web/conversation/message-sides';
import { MessageItem } from '~/web/conversation/messages/MessageItem';
import { WorkingMessage } from '~/web/conversation/WorkingMessage';
import { RemoveTicket } from '~/web/runs/RemoveTicket';

import { useStartAgain } from './hooks';
import { VmStep } from './VmNotice';
import './assets/starting-chat.css';

type FailedProps = { ticket: Ticket; error: string };

const Failed: FC<FailedProps> = ({ ticket, error }) => {
  const start = useStartAgain(ticket.key);
  const [removing, setRemoving] = useState(false);

  return (
    <>
      <ErrorNotice retry={() => start.mutate()}>{error}</ErrorNotice>
      <Button className="text-button" onPress={() => setRemoving(true)}>
        {VM_WORDS.removeChat}
      </Button>
      <RemoveTicket ticket={ticket} isOpen={removing} onOpenChange={setRemoving} />
    </>
  );
};

type StartingChatProps = {
  ticket: Ticket;
  starting: NonNullable<Ticket['starting']>;
  title?: ReactNode;
};

export const StartingChat: FC<StartingChatProps> = ({ ticket, starting, title }) => {
  const { vmState, createdAt } = ticket;
  const { message, error } = starting;
  const sides = useMessageSides();

  return (
    <div className="starting-chat">
      {title}
      <div className="timeline-content" {...sides}>
        <MessageItem message={{ id: 'first', role: 'user', text: message }} />
        {error ? (
          <Failed ticket={ticket} error={error} />
        ) : (
          <>
            <WorkingMessage activity={{ id: 'starting', since: createdAt }} />
            {vmState && vmState !== 'stopped' && <VmStep step={vmState} />}
          </>
        )}
      </div>
    </div>
  );
};
