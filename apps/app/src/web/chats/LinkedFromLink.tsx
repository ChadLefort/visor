import type { LinkedFrom } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { CornerUpLeft } from 'lucide-react';
import type { FC } from 'react';

import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { switchInstance } from '@/web/instances/useInstances';
import { useOpenOnInstance } from '@/web/instances/useOpenOnInstance';

/** Where a chat another linked instance asked for came from; pressing it opens that chat there. */
export const LinkedFromLink: FC<{ from: LinkedFrom }> = ({ from: { instance, chat } }) => {
  const { opening, unanswered, open } = useOpenOnInstance();

  return (
    <>
      <Button
        className="ticket-key linked-from"
        aria-label={`Open ${chat.summary} on ${instance.name}, where this chat was started`}
        isDisabled={opening}
        onPress={() =>
          void open(instance.name, () => switchInstance(instance.url, chat.path, instance.name))
        }
      >
        <CornerUpLeft size={14} aria-hidden="true" />
        <span className="linked-from-text">
          from {instance.name} · {chat.summary}
        </span>
      </Button>
      <InstanceUnanswered name={unanswered} />
    </>
  );
};
