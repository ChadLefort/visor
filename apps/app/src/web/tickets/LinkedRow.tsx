import { ProviderIcon } from '@visor/ui/BrandIcons';
import { useWorkingPet } from '@visor/ui/pets/useWorkingPet';
import { StatusIcon } from '@visor/ui/ui';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { FC } from 'react';
import { GridListItem } from 'react-aria-components';

import { ConversationRowContent } from '@/web/conversation-list/ConversationRowContent';
import { waitingOn } from '@/web/conversation-list/waiting-on';
import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { useOpenOnInstance } from '@/web/instances/useOpenOnInstance';

import { linkedRowKey, remotePage } from './attention';
import type { RemoteItem } from './linked-items';

export const LinkedRow: FC<{ item: RemoteItem }> = ({ item }) => {
  const { opening, unanswered, open } = useOpenOnInstance();

  // A working pet already says whose model it is, so the provider's mark steps aside for it.
  const pet = useWorkingPet(
    item.unseenCompletion ? 'completed' : item.status,
    item.provider,
    item.key,
  );

  // A linked row marks its chat waiting elsewhere or its question, never an orchestrator's reason.
  const waiting = waitingOn({ remoteWaiting: item.remoteWaiting, question: item.question });
  const label = `${item.summary} on ${item.instance.name}${item.snoozedUntil ? `. Open on ${item.instance.name} to unsnooze.` : ''}`;

  return (
    <GridListItem
      id={linkedRowKey(item)}
      textValue={label}
      className="ticket-item"
      {...{ [VIM.item]: true }}
      isDisabled={opening}
      onAction={() => void open(remotePage(item))}
    >
      <ConversationRowContent
        header={
          <>
            <span className="mono">{item.instance.name}</span>
            <span className="ticket-item-marks">
              {item.provider && !pet && <ProviderIcon provider={item.provider} size={14} />}
              {waiting ? (
                <StatusIcon status="waiting" label={waiting} />
              ) : item.unseenCompletion ? (
                <StatusIcon status="completed" label="Finished" />
              ) : (
                <StatusIcon status={item.status} pet={{ key: item.key, provider: item.provider }} />
              )}
            </span>
          </>
        }
        summary={item.summary}
      />
      <InstanceUnanswered name={unanswered} />
    </GridListItem>
  );
};
