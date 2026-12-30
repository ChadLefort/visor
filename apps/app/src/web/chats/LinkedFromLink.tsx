import { useRouter } from '@tanstack/react-router';
import type { LinkedFrom } from '@visor/shared/chats/ticket';
import { machineOf } from '@visor/shared/link/vm-address';
import { CornerUpLeft } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { LinkedInstanceMark } from '~/web/instances/LinkedInstanceMark';
import { useOpenOnInstance } from '~/web/instances/useOpenOnInstance';

export const LinkedFromLink: FC<{ from: LinkedFrom }> = ({ from: { instance, chat } }) => {
  const { opening, unanswered, open } = useOpenOnInstance();
  const { history } = useRouter();

  const machine = machineOf(instance.url);

  const openOrigin = () => {
    if (machine) {
      void open({ instance: { url: machine, name: instance.name }, page: chat.path });
    } else history.push(chat.path);
  };

  return (
    <>
      <Button
        className="ticket-key linked-from"
        aria-label={`Open ${chat.summary} on ${instance.name}, where this chat was started`}
        isDisabled={opening}
        onPress={openOrigin}
      >
        <CornerUpLeft size={14} aria-hidden="true" />
        from
        <LinkedInstanceMark url={instance.url} name={instance.name} label={instance.name} />
        <span className="linked-from-text">{chat.summary}</span>
      </Button>
      <InstanceUnanswered name={unanswered} />
    </>
  );
};
