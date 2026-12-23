import type { Ticket } from '@visor/shared/chats/ticket';
import { ticketRunsInLabel } from '@visor/shared/vms/runs-in';
import type { FC } from 'react';

import { RUNTIMES } from '~/web/runs/workspace-runtimes';

export const RunsInTag: FC<{ ticket: Ticket }> = ({ ticket }) => {
  const runtime = RUNTIMES[ticket.workspaceRuntime ?? 'host'];
  const label = ticketRunsInLabel(ticket);

  return (
    <span className="badge runs-in-tag" title={`Runs in: ${label}`}>
      <runtime.icon size={13} aria-hidden="true" />
      <span className="sr-only">Runs in: </span>
      <span className="runs-in-tag-label" data-run-shape="runs-in">
        {label}
      </span>
    </span>
  );
};
