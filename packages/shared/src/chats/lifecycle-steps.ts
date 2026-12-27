import { runsNeedYou } from '../workflow/runs';
import { stageProgress } from './stage-progress';
import { TICKET_STATUS_LABELS } from './ticket';
import type { Ticket } from './ticket';

type LifecycleStep = ReturnType<typeof stageProgress>[number] & {
  statusLabel?: string;
  reason?: string;
};

const currentLabel = (ticket: Ticket) =>
  runsNeedYou(ticket) ??
  (ticket.status === 'running' ? undefined : TICKET_STATUS_LABELS[ticket.status]);

export const lifecycleSteps = (ticket: Ticket): LifecycleStep[] =>
  stageProgress(ticket).map((step) => ({
    ...step,
    statusLabel: step.current ? currentLabel(ticket) : undefined,
  }));
