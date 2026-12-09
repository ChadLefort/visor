import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';

import { conversation, keyed } from '~/web/data/conversations';
import { snapshotKey } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';

import { WorkspaceRuntimeChoice } from './WorkspaceRuntimeChoice';

export const TicketRuntime: React.FC<{ ticket: Ticket }> = ({ ticket }) => {
  const client = useQueryClient();

  const change = useMutation({
    mutationFn: (workspaceRuntime: NonNullable<Ticket['workspaceRuntime']>) =>
      call(
        conversation['workspace-runtime'].$post(
          {
            ...keyed(ticket.key),
            json: { workspaceRuntime },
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
      {isChat(ticket) && !ticket.workspace ? (
        <WorkspaceRuntimeChoice
          value={ticket.workspaceRuntime ?? 'host'}
          onChange={(mode) => change.mutate(mode)}
          isDisabled={change.isPending}
        />
      ) : (
        <span>{ticket.workspaceRuntime === 'container' ? 'Dev container' : 'Host'}</span>
      )}
    </div>
  );
};
