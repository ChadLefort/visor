import { useMutation, useQueryClient } from '@tanstack/react-query';
import { canChangeProject } from '@visor/shared/chats/before-worktree';
import { requiresRepository } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import type * as React from 'react';

import { conversation, keyed } from '~/web/data/conversations';
import { snapshotKey } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { RepositoryPicker } from '~/web/repositories/RepositoryPicker';

export const TicketRepository: React.FC<{ ticket: Ticket }> = ({ ticket }) => {
  const client = useQueryClient();

  const change = useMutation({
    mutationFn: (path: string) =>
      call(
        conversation.repository.$post(
          { ...keyed(ticket.key), json: { path } },
          { init: { headers: IMAGE_REFS_HEADERS } },
        ),
      ),
    onSuccess: (snapshot) => client.setQueryData(snapshotKey(ticket.key), snapshot),
    onError: (error) => toast.error("Couldn't change the project", { error }),
    onSettled: () => refreshDashboard(client, { streamed: true }),
  });

  if (!requiresRepository(ticket)) return null;

  if (!canChangeProject(ticket)) {
    return (
      <div className="context-property">
        <span>Project</span>
        <span className="mono" title={ticket.repository}>
          {ticket.repository ? repositoryName(ticket.repository) : 'None'}
        </span>
      </div>
    );
  }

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
