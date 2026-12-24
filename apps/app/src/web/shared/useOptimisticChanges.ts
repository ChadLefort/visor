import { hashKey, notifyManager, useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  MutationCache,
  MutationCacheNotifyEvent,
  MutationKey,
  QueryClient,
  QueryKey,
} from '@tanstack/react-query';
import { toast } from '@visor/ui/toasts/toast';
import { useCallback, useState, useSyncExternalStore } from 'react';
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

const starts = (event: MutationCacheNotifyEvent) =>
  event.type === 'updated' && event.action.type === 'pending';

const keepWhileSame = () => {
  let last: readonly unknown[] = [];

  return (next: readonly unknown[]) => {
    if (next.length !== last.length || next.some((item, index) => item !== last[index])) {
      last = next;
    }

    return last;
  };
};

const usePendingVariables = (cache: MutationCache, mutationKey: MutationKey) => {
  const [keep] = useState(keepWhileSame);

  const read = () =>
    keep(cache.findAll({ mutationKey, status: 'pending' }).map(({ state }) => state.variables));

  const subscribe = useCallback(
    (changed: () => void) =>
      cache.subscribe((event) => {
        // oxlint-disable-next-line visor/comments -- TanStack Query tells React a timeout later, also in useMutationState
        // A dropped card would be drawn once where it was. The end of a change does wait, behind the
        // answer it leaves in the query cache.
        if (starts(event)) changed();
        else notifyManager.schedule(changed);
      }),
    [cache],
  );

  return useSyncExternalStore(subscribe, read, read);
};

export const usePendingChanges = <Change>(
  mutationKey: MutationKey,
  schema: z.ZodMiniType<Change>,
) =>
  usePendingVariables(useQueryClient().getMutationCache(), mutationKey).flatMap((variables) => {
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
