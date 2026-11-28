import { useNavigate } from '@tanstack/react-router';
import type { startedChat } from '@visor/shared/chats';
import { Button } from '@visor/ui/controls';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { ArrowRight, MessagesSquare } from 'lucide-react';
import type { FC } from 'react';

import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { switchInstance } from '~/web/instances/useInstances';
import { useOpenOnInstance } from '~/web/instances/useOpenOnInstance';

import { useMentionSources } from '../mentions/useMentionSources';
import '../assets/send-notes.css';

type StartedChatCardProps = { chat: NonNullable<ReturnType<typeof startedChat>> };

/**
 * A chat Visor started, here or on another linked instance, or carried on there; pressing it opens
 * it there.
 */
export const StartedChatCard: FC<StartedChatCardProps> = ({ chat }) => {
  const navigate = useNavigate();
  const { instance } = chat;
  // The badge is the switcher's, with the color and icon set for the instance in Settings.
  const member = useMentionSources().instances.find((item) => item.url === instance?.url);
  const elsewhere = useOpenOnInstance();

  // The address comes out of the tool's answer, which a chat's own title is part of. Only one that
  // is a linked instance's is somewhere to go; anything else stays a card that opens nothing.
  const unlinked = Boolean(instance) && !member;

  const open = () => {
    if (instance)
      void elsewhere.open(instance.name, () =>
        switchInstance(instance.url, `/chat/${chat.key}`, instance.name),
      );
    else void navigate({ to: '/chat/$key', params: { key: chat.key } });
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
            <span className="started-chat-on">
              {chat.continued ? 'Continued on' : 'Started on'}
            </span>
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
