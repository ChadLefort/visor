import { shortCommit } from '@visor/shared/git/commit-ids';
import type { GithubMerge, GithubPull } from '@visor/shared/github/github';
import { relativeTime } from '@visor/ui/display-time';

// GitHub works out conflicts after each push, so for a moment it doesn't know yet.
const MERGEABLE_LABELS = {
  mergeable: 'No conflicts with the base branch',
  conflicting: 'Conflicts with the base branch',
  unknown: 'Checking for conflicts with the base branch',
} as const;

type MergeFact = {
  state: GithubPull['state'];
  text: string;
  commit?: string;
  conflicting?: boolean;
};

const ago = (at: string | undefined, now: number) => (at ? `, ${relativeTime(at, now)}` : '');

export const mergeFact = (
  pull: Pick<GithubPull, 'state' | 'base' | 'mergeable'>,
  merge: Pick<GithubMerge, 'merged' | 'closedAt'>,
  now = Date.now(),
): MergeFact => {
  switch (pull.state) {
    case 'merged': {
      const by = merge.merged?.by ? ` by ${merge.merged.by}` : '';

      return {
        state: 'merged',
        text: `Merged into ${pull.base}${by}${ago(merge.merged?.at ?? merge.closedAt, now)}`,
        commit: merge.merged?.commit && shortCommit(merge.merged.commit),
      };
    }
    case 'closed':
      return { state: 'closed', text: `Closed without merging${ago(merge.closedAt, now)}` };
    default:
      return {
        state: 'open',
        text: MERGEABLE_LABELS[pull.mergeable],
        ...(pull.mergeable === 'conflicting' ? { conflicting: true } : {}),
      };
  }
};
