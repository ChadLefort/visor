import type { Ticket } from '@visor/shared/chats/ticket';
import { ticketRunsInLabel } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';

import { BlockedHosts } from '~/web/vms/BlockedHosts';
import { CodeFilesNote } from '~/web/vms/CodeFilesNote';

export const TicketRuntime: React.FC<{ ticket: Ticket }> = ({ ticket }) => (
  <>
    <div className="context-property">
      <span>{VM_WORDS.runsIn}</span>
      <span>{ticketRunsInLabel(ticket)}</span>
    </div>
    {ticket.vm && (
      <>
        <CodeFilesNote ticket={ticket} />
        <BlockedHosts folder={ticket.vm} updatedAt={ticket.updatedAt} />
      </>
    )}
  </>
);
