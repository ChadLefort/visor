import { useNavigate } from '@tanstack/react-router';
import type { startedChat } from '@visor/shared/chats/chats';
import { startedOn } from '@visor/shared/chats/hand-offs';
import { machineOf } from '@visor/shared/link/vm-address';
import { conversationPage, ITEM_PATHS } from '@visor/shared/navigation/web-shell';
import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { ArrowRight, MessagesSquare } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { switchInstance } from '~/web/instances/useInstances';
import { useOpenOnInstance } from '~/web/instances/useOpenOnInstance';

import { useMentionSources } from '../mentions/useMentionSources';
import '../assets/send-notes.css';

type StartedChatCardProps = { chat: NonNullable<ReturnType<typeof startedChat>> };

export const StartedChatCard: FC<StartedChatCardProps> = ({ chat }) => {
  const navigate = useNavigate();
  const { instance } = chat;
  const { instances } = useMentionSources();
  const member = instances.find((item) => item.url === instance?.url);
  const machine = instance && machineOf(instance.url);
  const elsewhere = useOpenOnInstance();

  // The address comes out of the tool's answer, which a chat's own title is part of. Only one that
  // is a linked instance's is somewhere to go; anything else stays a card that opens nothing.
  const unlinked = Boolean(machine) && !instances.some((item) => item.url === machine);

  const open = () => {
    if (instance && machine) {
      void elsewhere.open(instance.name, () =>
        switchInstance(machine, conversationPage('chat', chat.key), instance.name),
      );
    } else void navigate({ to: ITEM_PATHS.chat, params: { key: chat.key } });
  };

  return (
    <>
      <Button
        className="started-chat"
        isDisabled={unlinked || elsewhere.opening}
        onPress={open}
        aria-label={`Open ${chat.summary}${instance ? ` on ${instance.name}` : ''}`}
      >
        {instance ? (
          <>
            <span className="started-chat-on">{startedOn(chat.continued)}</span>
            <InstanceBadge name={instance.name} color={member?.color} icon={member?.icon} />
            <span className="started-chat-instance">{instance.name}</span>
          </>
        ) : (
          <>
            <MessagesSquare size={16} aria-hidden="true" />
            <span className="started-chat-on">Started a chat</span>
          </>
        )}
        <ArrowRight size={14} className="started-chat-on" aria-hidden="true" />
        <span className="started-chat-title">{chat.summary}</span>
      </Button>
      <InstanceUnanswered name={elsewhere.unanswered} />
    </>
  );
};
