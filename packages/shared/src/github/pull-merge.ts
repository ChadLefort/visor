import type { GithubMerge, GithubMergeMethod, GithubPull, GithubStack } from './github';

export const GITHUB_MERGE_METHOD_LABELS: Record<GithubMergeMethod, string> = {
  MERGE: 'Create a merge commit',
  SQUASH: 'Squash and merge',
  REBASE: 'Rebase and merge',
};

export const PULL_STATUS_ACTIONS = ['ready', 'draft', 'close', 'reopen'] as const;

export type PullStatusAction = (typeof PULL_STATUS_ACTIONS)[number];

export const pullStatusActions = (
  { state, draft }: Pick<GithubPull, 'state' | 'draft'>,
  editable: boolean,
): PullStatusAction[] => {
  if (!editable || state === 'merged') return [];

  return state === 'closed' ? ['reopen'] : [draft ? 'ready' : 'draft', 'close'];
};

type StackPart = GithubStack['pulls'][number];

export const mergeParts = (number: number, stack?: GithubStack): StackPart[] => {
  const place = stack?.pulls.find((part) => part.number === number);

  return place && stack
    ? stack.pulls.filter((part) => part.state === 'open' && part.position <= place.position)
    : [];
};

// oxlint-disable-next-line visor/comments
// GitHub keeps a pull request just marked ready as a draft until it says whether it can merge.
const waiting = (merge: Pick<GithubMerge, 'status'>, pull: Pick<GithubPull, 'draft' | 'base'>) => {
  switch (merge.status) {
    case 'draft':
      return pull.draft
        ? 'Drafts can’t be merged. Mark it ready for review first.'
        : 'Checking whether it can merge…';
    case 'conflicting':
      return 'Resolve the conflicts with the base branch first.';
    case 'blocked':
      return 'Waiting on required reviews or checks.';
    case 'behind':
      return `The branch is behind ${pull.base}. Update it on GitHub first.`;
    default:
      return undefined;
  }
};

const heldBy = (parts: StackPart[], number: number) => {
  for (const part of parts) {
    if (part.number === number) continue;

    if (part.draft) {
      return {
        reason: `#${part.number} is a draft. Mark it ready for review first.`,
        skippable: false,
      };
    }

    if (part.status === 'conflicting') {
      return { reason: `#${part.number} has conflicts with its base branch.`, skippable: false };
    }

    if (part.status === 'blocked' || part.status === 'behind') {
      return {
        reason: `#${part.number} is waiting on required reviews or checks.`,
        skippable: true,
      };
    }
  }

  return undefined;
};

// oxlint-disable-next-line visor/comments
/**
 * Why it can't merge yet, this one's reason first, and whether an admin may merge anyway, as GitHub
 * lets them, which never covers conflicts or a draft.
 */
export const mergeReadiness = (
  merge: Pick<GithubMerge, 'status' | 'bypass'>,
  pull: Pick<GithubPull, 'number' | 'draft' | 'base'>,
  parts: StackPart[],
) => {
  const own = waiting(merge, pull);
  const held = heldBy(parts, pull.number);
  const reason = own ?? held?.reason;

  const skippable =
    merge.bypass &&
    Boolean(reason) &&
    (!own || merge.status === 'blocked' || merge.status === 'behind') &&
    (!held || held.skippable);

  return { reason, skippable };
};
