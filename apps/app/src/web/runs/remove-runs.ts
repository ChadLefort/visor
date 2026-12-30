import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiPath } from '@visor/shared/api/api-paths';
import { RemovableRunsSchema, RemovedSchema } from '@visor/shared/chats/chats';
import { post, request } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';

import { refreshDashboard } from '~/web/data/update-dashboard';

const removableRunsKey = (key: string) => ['remove-runs', key] as const;

export const removableRunsOptions = (key: string) =>
  queryOptions({
    queryKey: removableRunsKey(key),
    queryFn: ({ signal }) =>
      request(apiPath('removeChat', { key }), RemovableRunsSchema, { signal }),
    select: ({ runs, choice }) => ({ keys: runs.map((run) => run.key), choice }),
  });

export const useRemovableRuns = (key: string, enabled: boolean) =>
  useQuery({ ...removableRunsOptions(key), enabled });

type RemoveBody = { runs?: boolean; seen?: string[] };

export const removeWithRuns = (key: string, body: RemoveBody) =>
  post(apiPath('removeChat', { key }), RemovedSchema, body);

export const useRemoveWithRuns = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (body: RemoveBody) => removeWithRuns(key, body),
    onSuccess: ({ stayed }) => {
      if (stayed.length) toast.warning(stayed.join(' '));
    },
    onError: () => client.invalidateQueries({ queryKey: removableRunsKey(key) }),
    onSettled: () => {
      void refreshDashboard(client, { conversation: key, streamed: true });
    },
  });
};
