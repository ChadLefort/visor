import { linkedRowKey } from '@visor/shared/needs-you/listed-needs';
import type { RemoteItem } from '@visor/shared/needs-you/priority';
import { remotePlace } from '@visor/shared/needs-you/remote-place';
import { StatusIcon } from '@visor/ui/feedback/ui';
import { InstanceMark } from '@visor/ui/marks/InstanceMark';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { FC } from 'react';
import { GridListItem } from 'react-aria-components';

import { ConversationRowContent } from '~/web/conversation-list/ConversationRowContent';
import { rowKey } from '~/web/conversation-list/row-key';
import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { useOpenOnInstance } from '~/web/instances/useOpenOnInstance';
import { RunRows, RunsPill } from '~/web/orchestration/RunFold';
import { useLinkedRunFold } from '~/web/orchestration/useRunFold';
import { useIsLinked } from '~/web/settings/instances/link-hooks';

import { AttentionIcon } from './AttentionIcon';

type LinkedRowProps = {
  item: RemoteItem;
  onSelect: (key: string) => void;
};

const LinkedStatus: FC<{ item: RemoteItem }> = ({ item }) => {
  if (item.remoteWaiting || item.runsWaiting?.length) return <AttentionIcon item={item} />;

  if (item.question) return <StatusIcon status="waiting" label="Asked you" />;

  if (item.unseenCompletion) return <StatusIcon status="completed" label="Finished" />;

  return <StatusIcon status={item.status} pet={{ key: item.key, provider: item.provider }} />;
};

export const LinkedRow: FC<LinkedRowProps> = ({ item, onSelect }) => {
  const { opening, unanswered, open } = useOpenOnInstance();
  const fold = useLinkedRunFold(linkedRowKey(item), item);
  const linked = useIsLinked();

  const label = `${item.summary} on ${item.instance.name}${item.snoozedUntil ? `. Open on ${item.instance.name} to unsnooze.` : ''}`;

  return (
    <>
      <GridListItem
        id={linkedRowKey(item)}
        textValue={label}
        className="ticket-item"
        {...{ [VIM.item]: true }}
        isDisabled={opening}
        onAction={() => void open(remotePlace(item, linked))}
      >
        <ConversationRowContent
          mark={<LinkedStatus item={item} />}
          title={item.summary}
          note={rowKey(item.key)}
        >
          <InstanceMark {...item.instance} />
        </ConversationRowContent>
        {fold.count > 0 && <RunsPill fold={fold} />}
        <InstanceUnanswered name={unanswered} />
      </GridListItem>
      <RunRows orchestrator={item} fold={fold} onSelect={onSelect} />
    </>
  );
};
