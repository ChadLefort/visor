import { runsOffHost } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { ticketRunsInLabel } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { Laptop, Server } from 'lucide-react';
import type { FC } from 'react';

export const RunsInTag: FC<{ ticket: Ticket }> = ({ ticket }) => {
  const Icon = runsOffHost(ticket.workspaceRuntime) ? Server : Laptop;
  const label = ticketRunsInLabel(ticket);

  return (
    <span className="badge runs-in-tag" title={`${VM_WORDS.runsIn}: ${label}`}>
      <Icon size={13} aria-hidden="true" />
      <span className="sr-only">{VM_WORDS.runsIn}: </span>
      <span className="runs-in-tag-label" data-run-shape="runs-in">
        {label}
      </span>
    </span>
  );
};
