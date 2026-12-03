import { StatusIcon } from '@visor/ui/feedback/ui';
import type { FC } from 'react';

import { waitingOn } from '~/web/conversation-list/waiting-on';

import type { AttentionItem } from './attention';

export const AttentionIcon: FC<{ item: AttentionItem }> = ({ item }) => {
  const waiting = waitingOn(item);

  return waiting ? (
    <StatusIcon status="waiting" label={waiting} />
  ) : (
    <StatusIcon status={item.unseenCompletion ? 'completed' : item.status} />
  );
};
