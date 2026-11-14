import type { CheckpointInfo } from '@earendil-works/pi-durable';

/**
 * For documents that keep only their latest state: store a full copy every so often, so Pi Durable
 * drops the changes before it instead of keeping and replaying every one since the document began.
 */
const compactHistory = (_value: unknown, _ops: unknown, { deltasSinceBase }: CheckpointInfo) =>
  deltasSinceBase >= 32;

export const LATEST_DOC_OPTIONS = {
  scope: 'conversation',
  history: 'latest',
  checkpointWhen: compactHistory,
  fork: 'initial',
} as const;
