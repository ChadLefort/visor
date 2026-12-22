import { stageProgress } from '@visor/shared/chats/stage-progress';
import type { Ticket } from '@visor/shared/chats/ticket';
import { runsNeedYou } from '@visor/shared/workflow/runs';
import { TICKET_STATUS } from '@visor/ui/feedback/status-presentation';

type LifecycleStep = ReturnType<typeof stageProgress>[number] & {
  statusLabel?: string;
  reason?: string;
};

// Runs that wait on the owner hold the stage that started them, so it says so.
const currentLabel = (ticket: Ticket) =>
  runsNeedYou(ticket) ??
  (ticket.status === 'running' ? undefined : TICKET_STATUS[ticket.status].label);

export const lifecycleSteps = (ticket: Ticket): LifecycleStep[] =>
  stageProgress(ticket).map((step) => ({
    ...step,
    statusLabel: step.current ? currentLabel(ticket) : undefined,
  }));
