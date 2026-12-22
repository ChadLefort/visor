import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { bulkRemoval, defaultRunsChoice, itemsWithRuns } from '@visor/shared/chats/bulk-actions';
import type { Picked, RunsChoice } from '@visor/shared/chats/bulk-actions';
import { settleEach } from '@visor/shared/chats/settle-each';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { toast } from '@visor/ui/toasts/toast';
import { useState } from 'react';
import type { FC } from 'react';

import { deselect } from '~/web/conversation-list/store';
import { useDashboardPart } from '~/web/data/dashboard';
import { snapshotKey } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { deleteLocalTask } from '~/web/local-tasks/hooks';
import { useDashboardView } from '~/web/router/workspace-state';
import { removableRunsOptions, removeWithRuns } from '~/web/runs/remove-runs';
import { removeConversation } from '~/web/runs/ticket-actions';

type RemoveSelectedProps = {
  items: readonly Picked[];
  current: string;
  onClose: () => void;
};

// A local task goes with its task at the revision its menu saw, as from its own confirm.
const removeOne = async ({ ticket, task }: Picked, runs?: RunsChoice) => {
  if (task) return deleteLocalTask(task.id, { revision: task.revision });

  if (!runs) return removeConversation(ticket.key);

  const { stayed } = await removeWithRuns(ticket.key, runs);

  if (stayed.length) toast.warning(stayed.join(' '));
};

const useRunsChoices = (items: readonly Picked[]) => {
  const conversations = useDashboardPart(conversationsOf).data ?? [];

  const splits = itemsWithRuns(items, conversations);

  const answers = useQueries({
    queries: splits.map(({ ticket }) => ({
      ...removableRunsOptions(ticket.key),
      select: defaultRunsChoice,
    })),
  });

  const choices = new Map(
    splits.flatMap(({ ticket }, index) => {
      const data = answers[index]?.data;

      return data ? [[ticket.key, data]] : [];
    }),
  );

  return {
    choices,
    loading: choices.size < splits.length && !answers.some((answer) => answer.error),
    error: answers.find((answer) => answer.error)?.error,
  };
};

// All at once; those that fail stay selected and in the dialog, so a retry takes up only them.
const useRemoveSelected = (current: string, choices: ReadonlyMap<string, RunsChoice>) => {
  const client = useQueryClient();
  const [view, setView] = useDashboardView();
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());

  const mutation = useMutation({
    retry: false,
    mutationFn: async (items: readonly Picked[]) => {
      const { done, failure } = await settleEach(
        items,
        (item) => removeOne(item, choices.get(item.ticket.key)),
        ({ ticket }) => ticket.summary,
        "couldn't be removed",
      );

      for (const { ticket } of done) {
        client.removeQueries({ queryKey: snapshotKey(ticket.key) });
        deselect(ticket.key);

        if (ticket.key === current) setView(view);
      }

      setRemoved((gone) => new Set([...gone, ...done.map(({ ticket }) => ticket.key)]));

      if (failure) throw failure;
    },
    onSettled: () => {
      void refreshDashboard(client, { streamed: true });
    },
  });

  return { mutation, removed };
};

export const RemoveSelected: FC<RemoveSelectedProps> = ({ items, current, onClose }) => {
  const runs = useRunsChoices(items);
  const { mutation, removed } = useRemoveSelected(current, runs.choices);
  const remaining = items.filter((item) => !removed.has(item.ticket.key));
  const shown = remaining.length ? remaining : items;
  const picked = shown.flatMap(({ ticket }) => runs.choices.get(ticket.key) ?? []);
  const { verb, title, notes } = bulkRemoval(shown, picked);

  return (
    <ConfirmDialog
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      confirmLabel={verb}
      pendingLabel={verb === 'Delete' ? 'Deleting...' : 'Removing...'}
      pending={mutation.isPending}
      error={mutation.error ?? runs.error}
      confirmDisabled={runs.loading}
      onConfirm={() => mutation.mutate(remaining, { onSuccess: onClose })}
    >
      {notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
    </ConfirmDialog>
  );
};
