import { lifecycleSteps } from '@visor/shared/chats/lifecycle-steps';
import type { Ticket } from '@visor/shared/chats/ticket';

export const stagesDone = (ticket: Ticket) => {
  const steps = lifecycleSteps(ticket);

  return {
    done: steps.filter(({ state }) => state === 'completed' || state === 'skipped').length,
    total: steps.length,
  };
};
