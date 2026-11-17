import { ProviderIcon } from '@visor/ui/BrandIcons';
import { useWorkingPet } from '@visor/ui/pets/useWorkingPet';
import { StatusIcon } from '@visor/ui/ui';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { type FC, lazy, Suspense } from 'react';
import { GridListItem } from 'react-aria-components';

import { ConversationRowContent } from '@/web/conversation-list/ConversationRowContent';
import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { useOpenOnInstance } from '@/web/instances/useOpenOnInstance';

import { linkedRowKey, openRemote, remoteInstanceName } from './attention';
import { AttentionIcon } from './AttentionIcon';
import type { RemoteItem } from './linked-items';

// Only an orchestrator elsewhere folds runs, so the sidebar's first load goes without them.
const LinkedRunsPill = lazy(() =>
  import('@/web/orchestration/LinkedRunFold').then((module) => ({
    default: module.LinkedRunsPill,
  })),
);

const LinkedRunRows = lazy(() =>
  import('@/web/orchestration/LinkedRunFold').then((module) => ({
    default: module.LinkedRunRows,
  })),
);

type LinkedRowProps = {
  item: RemoteItem;
  /** Opens a run of it that lives here. */
  onSelect: (key: string) => void;
};

export const LinkedRow: FC<LinkedRowProps> = ({ item, onSelect }) => {
  const { opening, unanswered, open } = useOpenOnInstance();
  const runs = Boolean(item.runs?.length);

  // A working pet already says whose model it is, so the provider's mark steps aside for it.
  const pet = useWorkingPet(
    item.unseenCompletion ? 'completed' : item.status,
    item.provider,
    item.key,
  );

  const label = `${item.summary} on ${item.instance.name}${item.snoozedUntil ? `. Open on ${item.instance.name} to unsnooze.` : ''}`;

  return (
    <>
      <GridListItem
        id={linkedRowKey(item)}
        textValue={label}
        className="ticket-item"
        {...{ [VIM.item]: true }}
        data-trailing={runs || undefined}
        isDisabled={opening}
        onAction={() => void open(remoteInstanceName(item), () => openRemote(item))}
      >
        <ConversationRowContent
          header={
            <>
              <span className="mono">{item.instance.name}</span>
              <span className="ticket-item-marks">
                {item.provider && !pet && <ProviderIcon provider={item.provider} size={14} />}
                {item.remoteWaiting ? (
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
        {runs && (
          <Suspense fallback={null}>
            <LinkedRunsPill fold={linkedRowKey(item)} orchestrator={item} />
          </Suspense>
        )}
        <InstanceUnanswered name={unanswered} />
      </GridListItem>
      {runs && (
        <Suspense fallback={null}>
          <LinkedRunRows fold={linkedRowKey(item)} orchestrator={item} onSelect={onSelect} />
        </Suspense>
      )}
    </>
  );
};
