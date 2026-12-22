import { useMutation, useQueryClient } from '@tanstack/react-query';
import { canChangeRuntime } from '@visor/shared/chats/before-worktree';
import { runtimeLabel } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';

import { conversation, keyed } from '~/web/data/conversations';
import { snapshotKey } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { VmPicker } from '~/web/vms/VmPicker';

import { RUNTIMES } from './workspace-runtimes';
import { WorkspaceRuntimeChoice } from './WorkspaceRuntimeChoice';

type RuntimeChange = { workspaceRuntime: NonNullable<Ticket['workspaceRuntime']>; vm?: string };

export const TicketRuntime: React.FC<{ ticket: Ticket }> = ({ ticket }) => {
  const client = useQueryClient();

  const change = useMutation({
    mutationFn: ({ workspaceRuntime, vm }: RuntimeChange) =>
      call(
        conversation['workspace-runtime'].$post(
          {
            ...keyed(ticket.key),
            json: { workspaceRuntime, ...(vm ? { vm } : {}) },
          },
          { init: { headers: IMAGE_REFS_HEADERS } },
        ),
      ),
    onSuccess: (snapshot) => client.setQueryData(snapshotKey(ticket.key), snapshot),
    // The choice shows the runtime the chat still has, ready for another pick.
    onError: (error) => toast.error("Couldn't change the runtime", { error }),
    onSettled: () => refreshDashboard(client, { streamed: true }),
  });

  return (
    <div className="context-property">
      <span>Runtime</span>
      {canChangeRuntime(ticket) ? (
        <>
          <WorkspaceRuntimeChoice
            options={RUNTIMES}
            value={ticket.workspaceRuntime ?? 'host'}
            onChange={(workspaceRuntime) => change.mutate({ workspaceRuntime })}
            isDisabled={change.isPending}
          />
          {ticket.workspaceRuntime === 'vm' && (
            <VmPicker
              folder={ticket.repository}
              value={ticket.vm}
              onChange={(vm) => change.mutate({ workspaceRuntime: 'vm', ...(vm ? { vm } : {}) })}
              isDisabled={change.isPending}
            />
          )}
        </>
      ) : (
        <span>{runtimeLabel(ticket.workspaceRuntime)}</span>
      )}
    </div>
  );
};
