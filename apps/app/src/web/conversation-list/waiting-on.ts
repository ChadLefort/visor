import { remoteWaitingLabel, type Ticket } from '@visor/shared/types';

import { orchestratorReason } from '~/web/orchestration/runs';

/**
 * What a conversation waits on the owner for, in a row's words: a chat it started on another
 * instance that waits there, its runs or the split it proposed, or a question its agent ended on.
 */
export const waitingOn = (
  item: Pick<Ticket, 'remoteWaiting' | 'runsWaiting' | 'lane' | 'question'>,
) => {
  if (item.remoteWaiting) return remoteWaitingLabel(item.remoteWaiting);

  return orchestratorReason(item) ?? (item.question ? 'Asked you' : undefined);
};
