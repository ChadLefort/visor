import type { GithubPull, GithubPullDetail, GithubThread } from '@visor/shared/github/github';
import { call } from '@visor/ui/api';
import * as z from 'zod/mini';

import { confirmInto, useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

import { github, invalidatePull, pullOptions, pullParam } from './queries';

const ResolveSchema = z.object({ thread: z.string(), resolved: z.boolean() });

type Resolution = z.infer<typeof ResolveSchema>;

const resolveIn = (threads: GithubThread[], changes: Resolution[]) =>
  threads.map((thread) => {
    const change = changes.findLast((each) => each.thread === thread.id);

    return change
      ? {
          ...thread,
          resolved: change.resolved,
          resolvable: !change.resolved,
          unresolvable: change.resolved,
        }
      : thread;
  });

export const useResolveThreads = (
  { repository, number }: Pick<GithubPull, 'repository' | 'number'>,
  threads: GithubThread[],
) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: ['github', 'threads', repository, number],
    schema: ResolveSchema,
    send: ({ thread, resolved }: Resolution) => {
      const threads = github.pulls[':owner'][':name'][':number'].threads;
      const input = { param: pullParam(repository, number), json: { thread } };

      return call(resolved ? threads.resolve.$post(input) : threads.unresolve.$post(input));
    },
    confirm: (client, change) =>
      confirmInto<GithubPullDetail>(client, pullOptions(repository, number).queryKey, (detail) => ({
        ...detail,
        threads: resolveIn(detail.threads, [change]),
      })),
    failed: ({ resolved }) => (resolved ? 'resolve the thread' : 'unresolve the thread'),
    retry: true,
    refresh: (client) => invalidatePull(client, repository, number),
  });

  return {
    threads: resolveIn(threads, pending),
    resolve: (thread: string, resolved: boolean) => push({ thread, resolved }),
  };
};
