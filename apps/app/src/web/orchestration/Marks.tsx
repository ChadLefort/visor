import type { Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { CornerUpLeft, GitFork } from 'lucide-react';
import type { FC } from 'react';

import { useSelectedTicket } from '@/web/router/workspace-state';

/** Beside the title of a conversation that split its work into runs. */
export const OrchestratorBadge: FC = () => (
  <span className="badge badge-accent orchestrator-badge">
    <GitFork size={13} aria-hidden="true" />
    Orchestrator
  </span>
);

/** Where a run came from; pressing it opens the conversation that started it. */
export const RunOfLink: FC<{ runOf: NonNullable<Ticket['runOf']> }> = ({ runOf }) => {
  const [, select] = useSelectedTicket();

  return (
    <Button
      className="ticket-key linked-from"
      aria-label={`Open ${runOf.summary}, which started this run`}
      onPress={() => select(runOf.key)}
    >
      <CornerUpLeft size={14} aria-hidden="true" />
      <span className="linked-from-text">Run of {runOf.summary}</span>
    </Button>
  );
};
