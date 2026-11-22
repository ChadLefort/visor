/**
 * Where a piece of work stands, for a Jira ticket or a pull request. A pull request keeps GitHub's
 * meanings and a lane takes the same stage where it means the same thing: waiting on a review,
 * approved, merged. On the web, `data-stage` on an element gives it the stage's color as `--stage`,
 * with `--stage-soft` and `--stage-text`.
 */
export const WORK_STAGES = [
  'new',
  'building',
  'review',
  'changes',
  'testing',
  'approved',
  'merged',
  'done',
  'stopped',
] as const;

export type WorkStage = (typeof WORK_STAGES)[number];
