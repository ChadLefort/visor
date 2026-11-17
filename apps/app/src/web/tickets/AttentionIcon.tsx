import { remoteWaitingLabel } from '@visor/shared/types';
import { StatusIcon } from '@visor/ui/ui';
import type { FC } from 'react';

import { orchestratorReason } from '@/web/orchestration/runs';

import type { AttentionItem } from './attention';

/**
 * An item's status, or that the agent, or a chat it started on another instance, asked the owner
 * something.
 */
export const AttentionIcon: FC<{ item: AttentionItem }> = ({ item }) => {
  if (item.remoteWaiting)
    return <StatusIcon status="waiting" label={remoteWaitingLabel(item.remoteWaiting)} />;

  const reason = orchestratorReason(item);

  if (reason) return <StatusIcon status="waiting" label={reason} />;

  return item.question ? (
    <StatusIcon status="waiting" label="Asked you" />
  ) : (
    <StatusIcon status={item.unseenCompletion ? 'completed' : item.status} />
  );
};
