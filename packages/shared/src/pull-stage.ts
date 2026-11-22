import type { GithubPull } from './github';
import type { WorkStage } from './work-stage';

export type PullLike = Pick<GithubPull, 'state' | 'draft'> &
  Partial<Pick<GithubPull, 'review' | 'mergeable'>>;

export const pullState = (pull: PullLike) =>
  pull.state === 'open' && pull.draft ? 'draft' : pull.state;

/** Each state's name, as GitHub shows it. */
export const PULL_STATE_LABELS = {
  open: 'Open',
  draft: 'Draft',
  merged: 'Merged',
  closed: 'Closed',
} as const satisfies Record<ReturnType<typeof pullState>, string>;

// An open pull request reads as its review does on GitHub: pending, changes requested, approved.
export const OPEN_PULL_STAGES: Record<GithubPull['review'], WorkStage> = {
  none: 'review',
  required: 'review',
  changes: 'changes',
  approved: 'approved',
};

// As GitHub draws them: a draft gray, a merge purple, a pull request closed unmerged red.
export const CLOSED_PULL_STAGES = { draft: 'new', merged: 'merged', closed: 'stopped' } as const;

export const OPEN_PULL_LABELS: Record<GithubPull['review'], string> = {
  none: 'Open',
  required: 'Review required',
  changes: 'Changes requested',
  approved: 'Approved',
};

/** What a pull request's stage says in words: its review while open, or that it's merged or closed. */
export const pullStatusLabel = (pull: PullLike) => {
  const state = pullState(pull);

  return state === 'open' ? OPEN_PULL_LABELS[pull.review ?? 'none'] : PULL_STATE_LABELS[state];
};

/** Where a pull request stands, in GitHub's colors, which Jira's lanes share where they agree. */
export const pullStage = (pull: PullLike): WorkStage => {
  const state = pullState(pull);

  return state === 'open' ? OPEN_PULL_STAGES[pull.review ?? 'none'] : CLOSED_PULL_STAGES[state];
};

/** Open with conflicts, which block the merge whatever the review says. Unknown isn't a conflict. */
export const pullConflicts = (pull: PullLike) =>
  pullState(pull) === 'open' && pull.mergeable === 'conflicting';

/** The state icon's stage: blocked by conflicts, like a failure, or else its review's. */
export const pullIconStage = (pull: PullLike): WorkStage =>
  pullConflicts(pull) ? 'stopped' : pullStage(pull);
