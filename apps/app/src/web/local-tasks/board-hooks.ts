import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { MoveBoardCardInput } from '@visor/shared/tasks/task-board';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';
import { hc } from 'hono/client';

import type { LocalTasksApp } from '@/server/local-tasks/route';
import { refreshDashboard, updateDashboard } from '@/web/data/update-dashboard';
import { writeAction } from '@/web/data/write-action';

const tasks = hc<LocalTasksApp>('/api')['local-tasks'];

export const useBoardMove = () => {
  const client = useQueryClient();

  const mutation = useMutation({
    mutationKey: ['board-planning-write'],
    retry: false,
    mutationFn: (input: MoveBoardCardInput) => call(tasks.board.move.$post({ json: input })),
    onSuccess: (planning) => {
      updateDashboard(client, (dashboard) => ({ ...dashboard, boardPlanning: planning }));
    },
    // The card stays where the board says it is; the toast says why it didn't move. No Try again:
    // the move carries the board's revision, so the same move again is refused once anything
    // changed, and dragging again reads the board as it now is.
    onError: (error) => toast.error("Couldn't move the card", { error }),
    onSettled: () => {
      void refreshDashboard(client, { streamed: true });
    },
  });

  return {
    pending: mutation.isPending,
    submit: writeAction(mutation.mutateAsync),
  };
};
