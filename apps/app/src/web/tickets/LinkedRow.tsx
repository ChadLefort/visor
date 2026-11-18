import { ProviderIcon } from '@visor/ui/BrandIcons';
import { InstanceMark } from '@visor/ui/InstanceMark';
import { useWorkingPet } from '@visor/ui/pets/useWorkingPet';
import { StatusIcon } from '@visor/ui/ui';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { FC } from 'react';
import { GridListItem } from 'react-aria-components';

import { ConversationRowContent } from '@/web/conversation-list/ConversationRowContent';
import { rowKey } from '@/web/conversation-list/row-key';
import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { useOpenOnInstance } from '@/web/instances/useOpenOnInstance';
import { RunRows, RunsPill } from '@/web/orchestration/RunFold';
import { useLinkedRunFold } from '@/web/orchestration/useRunFold';
import { useIsLinked } from '@/web/settings/instances/link-hooks';

import { linkedRowKey, openRemote, remoteInstanceName } from './attention';
import { AttentionIcon } from './AttentionIcon';
import type { RemoteItem } from './linked-items';

type LinkedRowProps = {
  item: RemoteItem;
  /** Opens a run of it that lives here. */
  onSelect: (key: string) => void;
};

export const LinkedRow: FC<LinkedRowProps> = ({ item, onSelect }) => {
  const { opening, unanswered, open } = useOpenOnInstance();
  const fold = useLinkedRunFold(linkedRowKey(item), item);
  const linked = useIsLinked();
  const key = rowKey(item.key);

  // A working pet already says whose model it is, so the provider's mark steps aside for it.
  const pet = useWorkingPet(
    item.unseenCompletion ? 'completed' : item.status,
    item.provider,
    item.key,
  );

  const label = `${item.summary} on ${item.instance.name}${item.snoozedUntil ? `. Open on ${item.instance.name} to unsnooze.` : ''}`;
  // It isn't on this instance, so it ends with that instance's mark, before its runs.
  const mark = <InstanceMark {...item.instance} iconOnly />;

  return (
    <>
      <GridListItem
        id={linkedRowKey(item)}
        textValue={label}
        className="ticket-item"
        {...{ [VIM.item]: true }}
        data-trailing
        isDisabled={opening}
        onAction={() => void open(remoteInstanceName(item, linked), () => openRemote(item, linked))}
      >
        <ConversationRowContent
          header={
            <>
              {key && <span className="mono">{key}</span>}
              <span className="ticket-item-marks">
                {item.provider && !pet && <ProviderIcon provider={item.provider} size={14} />}
                {item.remoteWaiting || item.runsWaiting?.length ? (
                  <AttentionIcon item={item} />
                ) : item.question ? (
                  <StatusIcon status="waiting" label="Asked you" />
                ) : item.unseenCompletion ? (
                  <StatusIcon status="completed" label="Finished" />
                ) : (
                  <StatusIcon
                    status={item.status}
                    pet={{ key: item.key, provider: item.provider }}
                  />
                )}
              </span>
            </>
          }
          summary={item.summary}
        />
        {fold.count > 0 ? (
          <RunsPill fold={fold} lead={mark} />
        ) : (
          <span className="row-trailing">{mark}</span>
        )}
        <InstanceUnanswered name={unanswered} />
      </GridListItem>
      <RunRows orchestrator={item} fold={fold} onSelect={onSelect} />
    </>
  );
};
