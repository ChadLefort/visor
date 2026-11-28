import { useMutation, useQueryClient } from '@tanstack/react-query';
import { requiresRepository, type Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';
import type * as React from 'react';

import { conversation, keyed } from '~/web/data/conversations';
import { snapshotKey } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { repositoryName, RepositoryPicker } from '~/web/repositories/RepositoryPicker';

// A coding ticket can switch repositories until its worktree exists.
export const TicketRepository: React.FC<{ ticket: Ticket }> = ({ ticket }) => {
  const client = useQueryClient();

  const change = useMutation({
    mutationFn: (path: string) =>
      call(conversation.repository.$post({ ...keyed(ticket.key), json: { path } })),
    onSuccess: (snapshot) => client.setQueryData(snapshotKey(ticket.key), snapshot),
    // The picker shows the project the ticket still has, ready for another pick.
    onError: (error) => toast.error("Couldn't change the project", { error }),
    onSettled: () => refreshDashboard(client, { streamed: true }),
  });

  if (!requiresRepository(ticket)) return null;

  if (ticket.workspace || !ticket.repository)
    return (
      <div className="context-property">
        <span>Project</span>
        <span className="mono" title={ticket.repository}>
          {ticket.repository ? repositoryName(ticket.repository) : 'None'}
        </span>
      </div>
    );

  return (
    <div className="field ticket-repository">
      <RepositoryPicker
        value={ticket.repository}
        onChange={(path) => {
          if (path && path !== ticket.repository) change.mutate(path);
        }}
        isDisabled={change.isPending}
      />
    </div>
  );
};
