import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { removeTakesRuns } from '@visor/shared/chats/archive';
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

import { removeLabel, removeVerb } from './menu';
import type { Picked } from './menu';
import { settleEach } from './settle-each';

type RemoveSelectedProps = {
  items: readonly Picked[];
  current: string;
  onClose: () => void;
};

type RunsChoice = { runs: boolean; seen: string[] };

// A local task goes with its task at the revision its menu saw, as from its own confirm.
const removeOne = async ({ ticket, task }: Picked, runs?: RunsChoice) => {
  if (task) return deleteLocalTask(task.id, { revision: task.revision });

  if (!runs) return removeConversation(ticket.key);

  const { stayed } = await removeWithRuns(ticket.key, runs);

  if (stayed.length) toast.warning(stayed.join(' '));
};

const useRunsChoices = (items: readonly Picked[]) => {
  const conversations = useDashboardPart(conversationsOf).data ?? [];

  const splits = items.filter(
    ({ ticket, task }) => !task && removeTakesRuns(ticket, conversations),
  );

  const answers = useQueries({
    queries: splits.map(({ ticket }) => removableRunsOptions(ticket.key)),
  });

  const choices = new Map(
    splits.flatMap(({ ticket }, index) => {
      const data = answers[index]?.data;

      return data ? [[ticket.key, { runs: data.choice?.ticked ?? false, seen: data.keys }]] : [];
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
  const verb = removeVerb(shown);
  const picked = shown.flatMap(({ ticket }) => runs.choices.get(ticket.key) ?? []);
  const taking = picked.some((choice) => choice.runs);

  return (
    <ConfirmDialog
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`${removeLabel(shown)}${taking ? ' and their runs' : ''}?`}
      confirmLabel={verb}
      pendingLabel={verb === 'Delete' ? 'Deleting...' : 'Removing...'}
      pending={mutation.isPending}
      error={mutation.error ?? runs.error}
      confirmDisabled={runs.loading}
      onConfirm={() => mutation.mutate(remaining, { onSuccess: onClose })}
    >
      <p>
        Visor stops each one and they leave the list. Their artifacts are deleted. Their files,
        worktrees and branches stay on disk
        {shown.some((item) => item.ticket.source === 'jira') ? ', and Jira is not changed' : ''}.
      </p>
      {taking && <p>Their runs leave with them.</p>}
      {picked.some((choice) => !choice.runs) && (
        <p>Runs still working stay as conversations of their own.</p>
      )}
      {shown.some((item) => item.task) && <p>Their local tasks are deleted too.</p>}
    </ConfirmDialog>
  );
};
