import {
  type QueryClient,
  useMutation,
  type UseMutationOptions,
  useQueryClient,
} from '@tanstack/react-query';

import { refreshDashboard } from '@/web/data/update-dashboard';
import { writeAction } from '@/web/data/write-action';
import { invalidatePlanning } from '@/web/planning/queries';

/** After a to-do, cron or event write: the dashboard, then the chats' planning, which it waits on. */
export const refreshPlanned = (client: QueryClient) => {
  void refreshDashboard(client, { streamed: true });

  return invalidatePlanning(client);
};

type DashboardWrite<Result, Input, Context> = Omit<
  UseMutationOptions<Result, Error, Input, Context>,
  'onSettled'
> & { refresh?: (client: QueryClient) => Promise<unknown> };

/** A write to something the dashboard lists, which reads it all again once the write settles. */
export const useDashboardWrite = <Result, Input, Context = unknown>({
  refresh = refreshPlanned,
  ...options
}: DashboardWrite<Result, Input, Context>) => {
  const client = useQueryClient();
  const mutation = useMutation({ ...options, onSettled: () => refresh(client) });

  return {
    ...mutation,
    pending: mutation.isPending,
    submit: writeAction<Input, Result>(mutation.mutateAsync),
  };
};
