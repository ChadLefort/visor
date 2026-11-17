import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RemovedSchema } from '@visor/shared/chats';
import type { Ticket } from '@visor/shared/types';
import { post, ticketPath } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';

import { useDashboardPart } from '@/web/data/dashboard';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { runsOf } from '@/web/orchestration/fold';

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

export type RunName = { title: string; live: boolean };

const isLive = (state: string | undefined) => state === 'working' || state === 'waiting';

/** An orchestrator's runs as the dialog names them, those here first. */
export const useRunNames = (ticket: Ticket): RunName[] => {
  const here = useDashboardPart((dashboard) => runsOf(dashboard, ticket.key)).data ?? [];

  return [
    ...here.map((run) => ({
      title: run.summary,
      live: run.runOf?.state ? isLive(run.runOf.state) : run.status === 'running',
    })),
    ...(ticket.runs ?? []).map((run) => ({
      title: run.instance ? `${run.title} (on ${run.instance.name})` : run.title,
      live: isLive(run.state),
    })),
  ];
};

/**
 * The choice to remove an orchestrator's runs with it: its label, what it does, and whether it
 * starts ticked, which it does only while no run still works or waits, since ticking stops them.
 */
export const runsChoice = (runs: readonly RunName[]) => {
  const count = runs.length;
  const titles = runs.map((run) => run.title);
  const named = count > 2 ? [...titles.slice(0, 2), `${count - 2} more`] : titles;
  const live = runs.filter((run) => run.live).length;

  const leaves =
    count === 1
      ? `${LIST.format(named)} leaves its list as well. Its files, worktree and branch stay on disk.`
      : `${LIST.format(named)} leave their lists as well. Their files, worktrees and branches stay on disk.`;

  const stops =
    live === 1
      ? '1 run is still working and stops.'
      : live > 1
        ? `${live} runs are still working and stop.`
        : '';

  return {
    label: count === 1 ? 'Remove its run too' : `Remove its ${count} runs too`,
    description: [leaves, stops].filter(Boolean).join(' '),
    ticked: live === 0,
  };
};

/**
 * Removes an orchestrator, with its runs or leaving them, and says which runs stayed where, like
 * those on an instance that isn't answering.
 */
export const useRemoveWithRuns = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (runs: boolean) => post(`${ticketPath(key)}/remove`, RemovedSchema, { runs }),
    onSuccess: ({ stayed }) => {
      if (stayed.length) toast.warning(stayed.join(' '));
    },
    onSettled: () => {
      void refreshDashboard(client, { conversation: key, streamed: true });
    },
  });
};
