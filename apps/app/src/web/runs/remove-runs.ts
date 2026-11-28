import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RemovableRunsSchema, RemovedSchema } from '@visor/shared/chats';
import { post, request, ticketPath } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';

import { refreshDashboard } from '~/web/data/update-dashboard';

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

export type RunName = { title: string; live: boolean };

/** The runs Remove would take with the conversation, as the server decides them, named. */
export const useRemovableRuns = (key: string) =>
  useQuery({
    queryKey: ['remove-runs', key],
    queryFn: ({ signal }) => request(`${ticketPath(key)}/remove`, RemovableRunsSchema, { signal }),
    select: ({ runs }) => ({
      keys: runs.map((run) => run.key),
      names: runs.map((run): RunName => ({
        title: run.instance ? `${run.title} (on ${run.instance})` : run.title,
        live: run.live,
      })),
    }),
  });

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
    mutationFn: (body: { runs: boolean; seen: string[] }) =>
      post(`${ticketPath(key)}/remove`, RemovedSchema, body),
    onSuccess: ({ stayed }) => {
      if (stayed.length) toast.warning(stayed.join(' '));
    },
    // Refused because its runs changed, the dialog names them afresh.
    onError: () => client.invalidateQueries({ queryKey: ['remove-runs', key] }),
    onSettled: () => {
      void refreshDashboard(client, { conversation: key, streamed: true });
    },
  });
};
