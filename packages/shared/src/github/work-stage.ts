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
