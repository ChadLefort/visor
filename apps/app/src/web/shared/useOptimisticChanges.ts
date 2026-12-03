import { hashKey, useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import type { MutationKey, QueryClient, QueryKey } from '@tanstack/react-query';
import { toast } from '@visor/ui/toasts/toast';
import type * as z from 'zod/mini';

type OptimisticChanges<Change, Result> = {
  /**
   * What the change does, like `move PROJ-1 to Done`. A refused one raises an error toast that reads
   * "Couldn't move PROJ-1 to Done" with the server's reason under it.
   */
  failed: (change: Change) => string;
  retry?: boolean;
  /**
   * What changes and on what, like `['github', 'labels', repository, number]`. Changes under one key
   * run one at a time, and each kind waits only on its own.
   */
  mutationKey: MutationKey;
  schema: z.ZodMiniType<Change>;
  send: (change: Change) => Promise<Result>;
  confirm: (client: QueryClient, change: Change, result: Result) => Promise<unknown>;
  refresh: (client: QueryClient) => Promise<unknown>;
};

/**
 * Writes a confirmed change into every cached answer under `queryKey`. A read already on its way may
 * predate the change, so that one is dropped first.
 */
export const confirmInto = async <Data>(
  client: QueryClient,
  queryKey: QueryKey,
  update: (data: Data) => Data,
) => {
  await client.cancelQueries({ queryKey });
  client.setQueriesData<Data>({ queryKey }, (data) => data && update(data));
};

export const usePendingChanges = <Change>(
  mutationKey: MutationKey,
  schema: z.ZodMiniType<Change>,
) =>
  useMutationState({
    filters: { mutationKey, status: 'pending' },
    select: (entry) => entry.state.variables,
  }).flatMap((variables) => {
    const change = schema.safeParse(variables);

    return change.success ? [change.data] : [];
  });

/**
 * Each change shows at once and goes to the server behind it. Changes run one at a time in the order
 * they were asked, so the server ends on the last choice; one that fails drops out on its own and
 * leaves the rest standing. `pending` is what's still on its way, to lay over what the server last
 * reported, so a read in the meantime can't undo it.
 */
export const useOptimisticChanges = <Change, Result = unknown>({
  mutationKey,
  schema,
  send,
  confirm,
  failed,
  retry,
  refresh,
}: OptimisticChanges<Change, Result>) => {
  const client = useQueryClient();

  const mutation = useMutation({
    mutationKey,
    scope: { id: hashKey(mutationKey) },
    mutationFn: send,
    onSuccess: (result, change) => confirm(client, change, result),
    onError: (error, change) =>
      toast.error(`Couldn't ${failed(change)}`, {
        error,
        retry: retry ? () => push(change) : undefined,
      }),
    onSettled: () => {
      if (client.isMutating({ mutationKey }) === 1) void refresh(client);
    },
  });

  const push = (change: Change) => mutation.mutate(change);

  return { pending: usePendingChanges(mutationKey, schema), push };
};
