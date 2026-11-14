import type { GithubPull, GithubPullDetail, GithubPulls } from '@visor/shared/github';
import { call } from '@visor/ui/api';
import * as z from 'zod/mini';

import {
  confirmInto,
  useOptimisticChanges,
  usePendingChanges,
} from '@/web/shared/useOptimisticChanges';

import { github, invalidatePull, pullOptions, pullParam, pullsOptions } from './queries';

/** Marking a pull request ready for review, or turning it back into a draft. */
const ReadyChangeSchema = z.object({
  repository: z.string(),
  number: z.number(),
  draft: z.boolean(),
});

type ReadyChange = z.infer<typeof ReadyChangeSchema>;

const READY_CHANGES = ['github', 'ready'];

const isFor = (pull: Pick<GithubPull, 'repository' | 'number'>, change: ReadyChange) =>
  pull.repository === change.repository && pull.number === change.number;

const applyDraft = (pull: GithubPull, change: ReadyChange) =>
  isFor(pull, change) ? { ...pull, draft: change.draft } : pull;

/**
 * The badge and the button follow the change at once. Merging doesn't: a draft can't merge, so
 * turning one back stops it straight away, but one marked ready waits for GitHub's own say.
 */
const applyReady = (detail: GithubPullDetail, change: ReadyChange): GithubPullDetail => ({
  ...detail,
  pull: applyDraft(detail.pull, change),
  merge: change.draft ? { ...detail.merge, status: 'draft' } : detail.merge,
});

const applyToLists = (pulls: GithubPulls, change: ReadyChange): GithubPulls => ({
  ...pulls,
  authored: pulls.authored.map((pull) => applyDraft(pull, change)),
  reviewing: pulls.reviewing.map((pull) => applyDraft(pull, change)),
});

/** Lays draft changes still on their way to GitHub over pull requests listed anywhere. */
export const usePendingDrafts = () => {
  const pending = usePendingChanges(READY_CHANGES, ReadyChangeSchema);

  return <Pull extends GithubPull>(pull: Pull): Pull => {
    const last = pending.findLast((change) => isFor(pull, change));

    return last ? { ...pull, draft: last.draft } : pull;
  };
};

const failed = ({ number, draft }: ReadyChange) =>
  draft ? `turn #${number} back into a draft` : `mark #${number} ready for review`;

export const usePullReady = (repository: string, number: number) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: [...READY_CHANGES, repository, number],
    schema: ReadyChangeSchema,
    send: ({ draft }: ReadyChange) =>
      call(
        github.pulls[':owner'][':name'][':number'][draft ? 'draft' : 'ready'].$post({
          param: pullParam(repository, number),
        }),
      ),
    confirm: (client, change) =>
      Promise.all([
        confirmInto<GithubPullDetail>(client, pullOptions(repository, number).queryKey, (detail) =>
          applyReady(detail, change),
        ),
        confirmInto<GithubPulls>(client, pullsOptions.queryKey, (pulls) =>
          applyToLists(pulls, change),
        ),
      ]),
    failed,
    retry: true,
    refresh: (client) => invalidatePull(client, repository, number),
  });

  return {
    /** The pull request as it shows: what GitHub last reported, with changes on their way. */
    show: (detail: GithubPullDetail) => pending.reduce(applyReady, detail),
    /** Marks it ready, or turns it back into a draft with `true`. */
    change: (draft: boolean) => push({ repository, number, draft }),
  };
};
