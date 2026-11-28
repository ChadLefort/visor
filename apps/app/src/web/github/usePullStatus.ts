import type { GithubPull, GithubPullDetail, GithubPulls } from '@visor/shared/github';
import { call } from '@visor/ui/api';
import * as z from 'zod/mini';

import {
  confirmInto,
  useOptimisticChanges,
  usePendingChanges,
} from '~/web/shared/useOptimisticChanges';

import {
  github,
  invalidatePull,
  pullHistoryOptions,
  pullOptions,
  pullParam,
  pullsOptions,
} from './queries';

const PULL_STATUS_ACTIONS = ['ready', 'draft', 'close', 'reopen'] as const;

export type PullStatusAction = (typeof PULL_STATUS_ACTIONS)[number];

/** Marking a pull request ready for review or turning it back into a draft, closing or reopening it. */
const StatusChangeSchema = z.object({
  repository: z.string(),
  number: z.number(),
  action: z.enum(PULL_STATUS_ACTIONS),
});

type StatusChange = z.infer<typeof StatusChangeSchema>;

const STATUS_CHANGES = ['github', 'status'];

// Reopening keeps a draft a draft, as GitHub does.
const CHANGED: Record<PullStatusAction, Partial<Pick<GithubPull, 'draft' | 'state'>>> = {
  ready: { draft: false },
  draft: { draft: true },
  close: { state: 'closed' },
  reopen: { state: 'open' },
};

const FAILED: Record<PullStatusAction, (number: number) => string> = {
  ready: (number) => `mark #${number} ready for review`,
  draft: (number) => `turn #${number} back into a draft`,
  close: (number) => `close #${number}`,
  reopen: (number) => `reopen #${number}`,
};

const isFor = (pull: Pick<GithubPull, 'repository' | 'number'>, change: StatusChange) =>
  pull.repository === change.repository && pull.number === change.number;

const applyToPull = <Pull extends GithubPull>(pull: Pull, change: StatusChange): Pull =>
  isFor(pull, change) ? { ...pull, ...CHANGED[change.action] } : pull;

/**
 * The badge and the button follow the change at once. Merging doesn't: a draft can't merge, so
 * turning one back stops it straight away, but one marked ready waits for GitHub's own say.
 */
const applyStatus = (detail: GithubPullDetail, change: StatusChange): GithubPullDetail => ({
  ...detail,
  pull: applyToPull(detail.pull, change),
  merge: change.action === 'draft' ? { ...detail.merge, status: 'draft' } : detail.merge,
});

const applyToLists = (pulls: GithubPulls, change: StatusChange): GithubPulls => ({
  ...pulls,
  authored: pulls.authored.map((pull) => applyToPull(pull, change)),
  reviewing: pulls.reviewing.map((pull) => applyToPull(pull, change)),
});

/** Lays status changes still on their way to GitHub over pull requests listed anywhere. */
export const usePendingStatus = () => {
  const pending = usePendingChanges(STATUS_CHANGES, StatusChangeSchema);

  return <Pull extends GithubPull>(pull: Pull): Pull => pending.reduce(applyToPull, pull);
};

export const usePullStatus = (repository: string, number: number) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: [...STATUS_CHANGES, repository, number],
    schema: StatusChangeSchema,
    send: ({ action }: StatusChange) =>
      call(
        github.pulls[':owner'][':name'][':number'][action].$post({
          param: pullParam(repository, number),
        }),
      ),
    confirm: (client, change) =>
      Promise.all([
        confirmInto<GithubPullDetail>(client, pullOptions(repository, number).queryKey, (detail) =>
          applyStatus(detail, change),
        ),
        confirmInto<GithubPulls>(client, pullsOptions.queryKey, (pulls) =>
          applyToLists(pulls, change),
        ),
      ]),
    failed: (change) => FAILED[change.action](change.number),
    retry: true,
    refresh: (client) =>
      Promise.all([
        invalidatePull(client, repository, number),
        client.invalidateQueries({ queryKey: pullHistoryOptions('closed').queryKey }),
      ]),
  });

  return {
    /** The pull request as it shows: what GitHub last reported, with changes on their way. */
    show: (detail: GithubPullDetail) => pending.reduce(applyStatus, detail),
    change: (action: PullStatusAction) => push({ repository, number, action }),
  };
};
