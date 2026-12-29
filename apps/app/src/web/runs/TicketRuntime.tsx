import { useMutation, useQueryClient } from '@tanstack/react-query';
import { canCarryOnHere } from '@visor/shared/chats/before-worktree';
import type { Ticket } from '@visor/shared/chats/ticket';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import { ticketRunsInLabel } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { Button } from 'react-aria-components';

import { conversation, keyed } from '~/web/data/conversations';
import { snapshotKey } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { BlockedHosts } from '~/web/vms/BlockedHosts';
import { CodeFilesNote } from '~/web/vms/CodeFilesNote';

const CarryOnHere: React.FC<{ ticket: Ticket }> = ({ ticket }) => {
  const client = useQueryClient();

  const carryOn = useMutation({
    mutationFn: () =>
      call(
        conversation['workspace-runtime'].$post(
          { ...keyed(ticket.key), json: { workspaceRuntime: 'host' } },
          { init: { headers: IMAGE_REFS_HEADERS } },
        ),
      ),
    onSuccess: (snapshot) => client.setQueryData(snapshotKey(ticket.key), snapshot),
    onError: (error) => toast.error(VM_WORDS.runtimeFailed, { error }),
    onSettled: () => refreshDashboard(client, { streamed: true }),
  });

  return (
    <Button
      className="button button-quiet"
      isDisabled={carryOn.isPending}
      onPress={() => carryOn.mutate()}
    >
      {VM_WORDS.carryOnHere}
    </Button>
  );
};

export const TicketRuntime: React.FC<{ ticket: Ticket }> = ({ ticket }) => (
  <>
    <div className="context-property">
      <span>{VM_WORDS.runsIn}</span>
      <span>{ticketRunsInLabel(ticket)}</span>
    </div>
    {canCarryOnHere(ticket) && <CarryOnHere ticket={ticket} />}
    {ticket.vm && (
      <>
        <CodeFilesNote ticket={ticket} />
        <BlockedHosts folder={ticket.vm} updatedAt={ticket.updatedAt} />
      </>
    )}
  </>
);
