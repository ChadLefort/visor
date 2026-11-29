import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryClient, UseMutationOptions } from '@tanstack/react-query';

import { refreshDashboard } from '~/web/data/update-dashboard';
import { writeAction } from '~/web/data/write-action';
import { invalidatePlanning } from '~/web/planning/queries';

export const refreshPlanned = (client: QueryClient) => {
  void refreshDashboard(client, { streamed: true });

  return invalidatePlanning(client);
};

type DashboardWrite<Result, Input, Context> = Omit<
  UseMutationOptions<Result, Error, Input, Context>,
  'onSettled'
> & { refresh?: (client: QueryClient) => Promise<unknown> };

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
