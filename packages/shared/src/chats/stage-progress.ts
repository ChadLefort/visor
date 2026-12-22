import type { Stage, Ticket, TicketStatus } from './ticket';

type StagedWork = Pick<Ticket, 'results' | 'stages' | 'status' | 'stage'>;

// oxlint-disable-next-line visor/comments -- how the server records a return
// Going back runs the target stage and the ones after it again, so their results from before the
// last return no longer count.
const standingResults = (ticket: StagedWork) => {
  const last = ticket.results.findLastIndex((result) => result.outcome === 'returned');
  const target = ticket.results[last]?.returnedTo;

  if (!target) return ticket.results;

  const order = ticket.stages.map((stage) => stage.id);
  const from = order.indexOf(target);

  return ticket.results.filter(
    (result, index) => index > last || order.indexOf(result.stage) < from,
  );
};

const stageState = (
  ticket: StagedWork,
  stage: Stage,
  current: boolean,
): TicketStatus | 'skipped' | 'pending' => {
  if (current) return ticket.status;

  const outcomes = standingResults(ticket).filter((result) => result.stage === stage);

  if (outcomes.some((result) => result.outcome === 'completed')) return 'completed';

  if (outcomes.some((result) => result.outcome === 'skipped')) return 'skipped';

  return 'pending';
};

export const stageProgress = (ticket: StagedWork) =>
  ticket.stages.map(({ id, name }) => {
    const current = id === ticket.stage && ticket.status !== 'completed';

    return { id, label: name, state: stageState(ticket, id, current), current };
  });
