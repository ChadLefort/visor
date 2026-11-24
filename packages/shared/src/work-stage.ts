/**
 * Where a piece of work stands, for a Jira ticket or a pull request; `data-stage` on an element
 * gives it `--stage`, `--stage-soft` and `--stage-text`.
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
