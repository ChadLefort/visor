import { StatusIcon } from '@visor/ui/ui';
import type { FC } from 'react';

import { waitingOn } from '~/web/conversation-list/waiting-on';

import type { AttentionItem } from './attention';

/**
 * An item's status, or that the agent, or a chat it started on another instance, asked the owner
 * something.
 */
export const AttentionIcon: FC<{ item: AttentionItem }> = ({ item }) => {
  const waiting = waitingOn(item);

  return waiting ? (
    <StatusIcon status="waiting" label={waiting} />
  ) : (
    <StatusIcon status={item.unseenCompletion ? 'completed' : item.status} />
  );
};
