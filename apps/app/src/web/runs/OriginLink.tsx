import type { LinkedFrom, Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { CornerUpLeft } from 'lucide-react';
import type { FC } from 'react';

import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { useOpenConversation, useOpenOnInstance } from '@/web/instances/useOpenOnInstance';

type OriginButtonProps = {
  label: string;
  text: string;
  opener: { opening: boolean; unanswered?: string };
  onPress: () => void;
};

const OriginButton: FC<OriginButtonProps> = ({ label, text, opener, onPress }) => (
  <>
    <Button
      className="ticket-key linked-from"
      aria-label={label}
      isDisabled={opener.opening}
      onPress={onPress}
    >
      <CornerUpLeft size={14} aria-hidden="true" />
      <span className="linked-from-text">{text}</span>
    </Button>
    <InstanceUnanswered name={opener.unanswered} />
  </>
);

/** Where a chat another linked instance asked for came from; pressing it opens that chat there. */
export const LinkedFromLink: FC<{ from: LinkedFrom }> = ({ from: { instance, chat } }) => {
  const opener = useOpenOnInstance();

  return (
    <OriginButton
      label={`Open ${chat.summary} on ${instance.name}, where this chat was started`}
      text={`from ${instance.name} · ${chat.summary}`}
      opener={opener}
      onPress={() => void opener.open({ instance, path: chat.path })}
    />
  );
};

/**
 * Where a run came from; pressing it opens the conversation that started it, on its own instance
 * when that isn't this one.
 */
export const RunOfLink: FC<{ runOf: NonNullable<Ticket['runOf']> }> = ({ runOf }) => {
  const opener = useOpenConversation();
  const { key, summary, instance } = runOf;
  const where = instance ? ` on ${instance.name}` : '';

  return (
    <OriginButton
      label={`Open ${summary}${where}, which started this run`}
      text={`Run of ${summary}${where}`}
      opener={opener}
      onPress={() =>
        opener.open(
          instance
            ? // One started before instances named their page falls back to the staged route.
              { instance, path: instance.path ?? `/development/${encodeURIComponent(key)}` }
            : key,
        )
      }
    />
  );
};
