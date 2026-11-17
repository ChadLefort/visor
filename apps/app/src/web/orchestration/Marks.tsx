import { GitFork } from 'lucide-react';
import type { FC } from 'react';

/** Beside the title of a conversation that split its work into runs. */
export const OrchestratorBadge: FC = () => (
  <span className="badge badge-accent orchestrator-badge">
    <GitFork size={13} aria-hidden="true" />
    Orchestrator
  </span>
);
