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
} as const;

/**
 * A review decision as GitHub words it and the stage it colors, which the lists' review badge
 * shows; an unreviewed pull request has none.
 */
export const PULL_REVIEWS = {
  required: { label: 'Review required', stage: 'review' },
  changes: { label: 'Changes requested', stage: 'changes' },
  approved: { label: 'Approved', stage: 'approved' },
} as const satisfies Record<
  Exclude<GithubPull['review'], 'none'>,
  { label: string; stage: WorkStage }
>;

// An open pull request reads as its review does on GitHub: pending, changes requested, approved.
const openReview = (review: GithubPull['review'] = 'none'): { label: string; stage: WorkStage } =>
  review === 'none' ? { label: PULL_STATE_LABELS.open, stage: 'review' } : PULL_REVIEWS[review];

// As GitHub draws them: a draft gray, a merge purple, a pull request closed unmerged red.
const STATE_STAGES = { draft: 'new', merged: 'merged', closed: 'stopped' } as const;

/** What a pull request's stage says in words: its review while open, or that it's merged or closed. */
export const pullStatusLabel = (pull: PullLike) => {
  const state = pullState(pull);

  return state === 'open' ? openReview(pull.review).label : PULL_STATE_LABELS[state];
};

/** Where a pull request stands, in GitHub's colors, which Jira's lanes share where they agree. */
export const pullStage = (pull: PullLike): WorkStage => {
  const state = pullState(pull);

  return state === 'open' ? openReview(pull.review).stage : STATE_STAGES[state];
};

/** A pull request read from GitHub, with its stage and that in words. */
export const withStage = <T extends PullLike>(pull: T) => ({
  ...pull,
  stage: pullStage(pull),
  statusLabel: pullStatusLabel(pull),
});

/** Open with conflicts, which block the merge whatever the review says. Unknown isn't a conflict. */
export const pullConflicts = (pull: PullLike) =>
  pullState(pull) === 'open' && pull.mergeable === 'conflicting';

/** The state icon's stage: blocked by conflicts, like a failure, or else its review's. */
export const pullIconStage = (pull: PullLike): WorkStage =>
  pullConflicts(pull) ? 'stopped' : pullStage(pull);
