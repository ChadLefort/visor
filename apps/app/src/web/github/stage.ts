import type { GithubPull } from '@visor/shared/github';
import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from 'lucide-react';

import type { WorkStage } from '@/web/shared/stage';

export type PullLike = Pick<GithubPull, 'state' | 'draft'> &
  Partial<Pick<GithubPull, 'review' | 'mergeable'>>;

export const pullState = (pull: PullLike) =>
  pull.state === 'open' && pull.draft ? 'draft' : pull.state;

/** Each state's name and icon, as GitHub shows them. */
export const PULL_STATES = {
  open: { label: 'Open', icon: GitPullRequest },
  draft: { label: 'Draft', icon: GitPullRequestDraft },
  merged: { label: 'Merged', icon: GitMerge },
  closed: { label: 'Closed', icon: GitPullRequestClosed },
} as const;

// An open pull request reads as its review does on GitHub: pending, changes requested, approved.
const OPEN_STAGES: Record<GithubPull['review'], WorkStage> = {
  none: 'review',
  required: 'review',
  changes: 'changes',
  approved: 'approved',
};

// As GitHub draws them: a draft gray, a merge purple, a pull request closed unmerged red.
const STATE_STAGES = { draft: 'new', merged: 'merged', closed: 'stopped' } as const;

const OPEN_LABELS: Record<GithubPull['review'], string> = {
  none: 'Open',
  required: 'Review required',
  changes: 'Changes requested',
  approved: 'Approved',
};

/** What a pull request's stage says in words: its review while open, or that it's merged or closed. */
export const pullStatusLabel = (pull: PullLike) => {
  const state = pullState(pull);

  return state === 'open' ? OPEN_LABELS[pull.review ?? 'none'] : PULL_STATES[state].label;
};

/** Where a pull request stands, in GitHub's colors, which Jira's lanes share where they agree. */
export const pullStage = (pull: PullLike): WorkStage => {
  const state = pullState(pull);

  return state === 'open' ? OPEN_STAGES[pull.review ?? 'none'] : STATE_STAGES[state];
};

/** Open with conflicts, which block the merge whatever the review says. Unknown isn't a conflict. */
export const pullConflicts = (pull: PullLike) =>
  pullState(pull) === 'open' && pull.mergeable === 'conflicting';

/** The state icon's stage: blocked by conflicts, like a failure, or else its review's. */
export const pullIconStage = (pull: PullLike): WorkStage =>
  pullConflicts(pull) ? 'stopped' : pullStage(pull);
