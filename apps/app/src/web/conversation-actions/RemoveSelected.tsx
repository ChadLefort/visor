import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { type FC, useState } from 'react';

import { deselect } from '@/web/conversation-list/store';
import { snapshotKey } from '@/web/data/query-keys';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { deleteLocalTask } from '@/web/local-tasks/hooks';
import { useDashboardView } from '@/web/router/workspace-state';
import { removeConversation } from '@/web/runs/ticket-actions';

import { type Picked, removeLabel, removeVerb } from './menu';

type RemoveSelectedProps = {
  items: readonly Picked[];
  /** The open page's row; removing it goes back to its list, as removing one row does. */
  current: string;
  onClose: () => void;
};

// A local task goes with its task at the revision its menu saw, as from its own confirm.
const removeOne = ({ ticket, task }: Picked) =>
  task ? deleteLocalTask(task.id, { revision: task.revision }) : removeConversation(ticket.key);

// All at once; those that fail stay selected and in the dialog, so a retry takes up only them.
const useRemoveSelected = (current: string) => {
  const client = useQueryClient();
  const [view, setView] = useDashboardView();
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());

  const mutation = useMutation({
    retry: false,
    mutationFn: async (items: readonly Picked[]) => {
      const results = await Promise.allSettled(items.map(removeOne));
      const gone = items.filter((_, index) => results[index]?.status === 'fulfilled');

      for (const { ticket } of gone) {
        client.removeQueries({ queryKey: snapshotKey(ticket.key) });
        deselect(ticket.key);

        if (ticket.key === current) setView(view);
      }

      setRemoved((done) => new Set([...done, ...gone.map(({ ticket }) => ticket.key)]));

      const failed = results.find((result) => result.status === 'rejected');

      if (failed) throw failed.reason;
    },
    onSettled: () => {
      void refreshDashboard(client, { streamed: true });
    },
  });

  return { mutation, removed };
};

export const RemoveSelected: FC<RemoveSelectedProps> = ({ items, current, onClose }) => {
  const { mutation, removed } = useRemoveSelected(current);
  const remaining = items.filter((item) => !removed.has(item.ticket.key));
  const shown = remaining.length ? remaining : items;
  const verb = removeVerb(shown);

  return (
    <ConfirmDialog
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`${removeLabel(shown)}?`}
      confirmLabel={verb}
      pendingLabel={verb === 'Delete' ? 'Deleting...' : 'Removing...'}
      pending={mutation.isPending}
      error={mutation.error}
      onConfirm={() => mutation.mutate(remaining, { onSuccess: onClose })}
    >
      <p>
        Visor stops each one and they leave the list. Their artifacts are deleted. Their files,
        worktrees and branches stay on disk
        {shown.some((item) => item.ticket.source === 'jira') ? ', and Jira is not changed' : ''}.
      </p>
      {shown.some((item) => item.task) && <p>Their local tasks are deleted too.</p>}
    </ConfirmDialog>
  );
};
