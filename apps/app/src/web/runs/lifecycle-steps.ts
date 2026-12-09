import type { Stage, Ticket, TicketStatus } from '@visor/shared/chats/ticket';
import { TICKET_STATUS } from '@visor/ui/feedback/status-presentation';

import { runsNeedYou } from '~/web/orchestration/runs';

type LifecycleStep = {
  id: string;
  label: string;
  state: TicketStatus | 'skipped' | 'pending';
  current: boolean;
  statusLabel?: string;
  reason?: string;
};

// Going back runs the target stage and the ones after it again, so their results from before the
// last return no longer count.
const standingResults = (ticket: Ticket) => {
  const last = ticket.results.findLastIndex((result) => result.outcome === 'returned');
  const target = ticket.results[last]?.returnedTo;

  if (!target) return ticket.results;

  const order = ticket.stages.map((stage) => stage.id);
  const from = order.indexOf(target);

  return ticket.results.filter(
    (result, index) => index > last || order.indexOf(result.stage) < from,
  );
};

const stageState = (ticket: Ticket, stage: Stage, current: boolean): LifecycleStep['state'] => {
  if (current) return ticket.status;

  const outcomes = standingResults(ticket).filter((result) => result.stage === stage);

  if (outcomes.some((result) => result.outcome === 'completed')) return 'completed';

  if (outcomes.some((result) => result.outcome === 'skipped')) return 'skipped';

  return 'pending';
};

// Runs that wait on the owner hold the stage that started them, so it says so.
const currentLabel = (ticket: Ticket) =>
  runsNeedYou(ticket) ??
  (ticket.status === 'running' ? undefined : TICKET_STATUS[ticket.status].label);

export const lifecycleSteps = (ticket: Ticket): LifecycleStep[] => {
  return ticket.stages.map(({ id, name }) => {
    const current = id === ticket.stage && ticket.status !== 'completed';

    return {
      id,
      label: name,
      state: stageState(ticket, id, current),
      current,
      statusLabel: current ? currentLabel(ticket) : undefined,
    };
  });
};
