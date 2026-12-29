import { useMutation, useQueryClient } from '@tanstack/react-query';
import { canChangeRuntime } from '@visor/shared/chats/before-worktree';
import type { Ticket } from '@visor/shared/chats/ticket';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import { ticketRunsInChoices, ticketRunsInId, ticketRunsInLabel } from '@visor/shared/vms/runs-in';
import type { TicketRunsIn } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';

import { conversation, keyed } from '~/web/data/conversations';
import { snapshotKey } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { BlockedHosts } from '~/web/vms/BlockedHosts';
import { CodeFilesNote } from '~/web/vms/CodeFilesNote';
import { useKnownVms } from '~/web/vms/hooks';

import { RUNTIMES } from './workspace-runtimes';
import { WorkspaceRuntimeChoice } from './WorkspaceRuntimeChoice';

const RuntimeChoice: React.FC<{ ticket: Ticket }> = ({ ticket }) => {
  const client = useQueryClient();
  const choices = ticketRunsInChoices(ticket, useKnownVms());

  const change = useMutation({
    mutationFn: ({ runtime, vm }: TicketRunsIn) =>
      call(
        conversation['workspace-runtime'].$post(
          {
            ...keyed(ticket.key),
            json: { workspaceRuntime: runtime, ...(vm ? { vm } : {}) },
          },
          { init: { headers: IMAGE_REFS_HEADERS } },
        ),
      ),
    onSuccess: (snapshot) => client.setQueryData(snapshotKey(ticket.key), snapshot),
    onError: (error) => toast.error(VM_WORDS.runtimeFailed, { error }),
    onSettled: () => refreshDashboard(client, { streamed: true }),
  });

  return (
    <WorkspaceRuntimeChoice
      options={Object.fromEntries(
        choices.map((choice) => [choice.id, { ...choice, icon: RUNTIMES[choice.runtime].icon }]),
      )}
      value={ticketRunsInId(ticket)}
      onChange={(id) => {
        const picked = choices.find((choice) => choice.id === id);

        if (picked) change.mutate(picked);
      }}
      isDisabled={change.isPending}
    />
  );
};

export const TicketRuntime: React.FC<{ ticket: Ticket }> = ({ ticket }) => (
  <>
    <div className="context-property">
      <span>{VM_WORDS.runsIn}</span>
      {canChangeRuntime(ticket) ? (
        <RuntimeChoice ticket={ticket} />
      ) : (
        <span>{ticketRunsInLabel(ticket)}</span>
      )}
    </div>
    {ticket.vm && (
      <>
        <CodeFilesNote ticket={ticket} />
        <BlockedHosts folder={ticket.vm} updatedAt={ticket.updatedAt} />
      </>
    )}
  </>
);
