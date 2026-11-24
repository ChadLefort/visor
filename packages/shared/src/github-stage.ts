import type { GithubPull } from './github';
import type { WorkStage } from './work-stage';

export type PullLike = Pick<GithubPull, 'state' | 'draft'> &
  Partial<Pick<GithubPull, 'review' | 'mergeable'>>;

export const pullState = (pull: PullLike) =>
  pull.state === 'open' && pull.draft ? 'draft' : pull.state;

export const PULL_STATE_LABELS = {
  open: 'Open',
  draft: 'Draft',
  merged: 'Merged',
  closed: 'Closed',
} as const;

export const PULL_REVIEWS = {
  required: { label: 'Review required', stage: 'review' },
  changes: { label: 'Changes requested', stage: 'changes' },
  approved: { label: 'Approved', stage: 'approved' },
} as const satisfies Record<
  Exclude<GithubPull['review'], 'none'>,
  { label: string; stage: WorkStage }
>;

const openReview = (review: GithubPull['review'] = 'none'): { label: string; stage: WorkStage } =>
  review === 'none' ? { label: PULL_STATE_LABELS.open, stage: 'review' } : PULL_REVIEWS[review];

// As GitHub draws them: a draft gray, a merge purple, a pull request closed unmerged red.
const STATE_STAGES = { draft: 'new', merged: 'merged', closed: 'stopped' } as const;

export const pullStatusLabel = (pull: PullLike) => {
  const state = pullState(pull);

  return state === 'open' ? openReview(pull.review).label : PULL_STATE_LABELS[state];
};

export const pullStage = (pull: PullLike): WorkStage => {
  const state = pullState(pull);

  return state === 'open' ? openReview(pull.review).stage : STATE_STAGES[state];
};

export const withStage = <T extends PullLike>(pull: T) => ({
  ...pull,
  stage: pullStage(pull),
  statusLabel: pullStatusLabel(pull),
});

/** Open with conflicts, which block the merge whatever the review says. Unknown isn't a conflict. */
export const pullConflicts = (pull: PullLike) =>
  pullState(pull) === 'open' && pull.mergeable === 'conflicting';

export const pullIconStage = (pull: PullLike): WorkStage =>
  pullConflicts(pull) ? 'stopped' : pullStage(pull);
