import type { GithubPull, GithubPullDetail, GithubThread } from '@visor/shared/github';
import { call } from '@visor/ui/api';
import * as z from 'zod/mini';

import { confirmInto, useOptimisticChanges } from '@/web/shared/useOptimisticChanges';

import { github, invalidatePull, pullOptions, pullParam } from './queries';

const ResolveSchema = z.object({ thread: z.string() });

const resolveIn = (threads: GithubThread[], ids: Set<string>) =>
  threads.map((thread) =>
    ids.has(thread.id) ? { ...thread, resolved: true, resolvable: false } : thread,
  );

/** Review threads with the ones being resolved shown resolved already, before GitHub answers. */
export const useResolveThreads = (
  { repository, number }: Pick<GithubPull, 'repository' | 'number'>,
  threads: GithubThread[],
) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: ['github', 'threads', repository, number],
    schema: ResolveSchema,
    send: ({ thread }: z.infer<typeof ResolveSchema>) =>
      call(
        github.pulls[':owner'][':name'][':number'].threads.resolve.$post({
          param: pullParam(repository, number),
          json: { thread },
        }),
      ),
    confirm: (client, { thread }) =>
      confirmInto<GithubPullDetail>(client, pullOptions(repository, number).queryKey, (detail) => ({
        ...detail,
        threads: resolveIn(detail.threads, new Set([thread])),
      })),
    failed: () => 'resolve the thread',
    retry: true,
    refresh: (client) => invalidatePull(client, repository, number),
  });

  return {
    threads: resolveIn(threads, new Set(pending.map(({ thread }) => thread))),
    resolve: (thread: string) => push({ thread }),
  };
};
