import { remoteWaitingLabel } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { orchestratorReason } from '@visor/shared/workflow/runs';

export const waitingOn = (
  item: Pick<Ticket, 'remoteWaiting' | 'runsWaiting' | 'lane' | 'question'>,
) => {
  if (item.remoteWaiting) return remoteWaitingLabel(item.remoteWaiting);

  return orchestratorReason(item) ?? (item.question ? 'Asked you' : undefined);
};
