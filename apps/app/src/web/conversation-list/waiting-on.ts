import { remoteWaitingLabel } from '@visor/shared/types';
import type { Ticket } from '@visor/shared/types';

import { orchestratorReason } from '~/web/orchestration/runs';

export const waitingOn = (
  item: Pick<Ticket, 'remoteWaiting' | 'runsWaiting' | 'lane' | 'question'>,
) => {
  if (item.remoteWaiting) return remoteWaitingLabel(item.remoteWaiting);

  return orchestratorReason(item) ?? (item.question ? 'Asked you' : undefined);
};
