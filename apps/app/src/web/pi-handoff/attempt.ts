import {
  type PiForkInput,
  type PiForkPreparation,
  type PiForkResult,
} from '@visor/shared/pi-handoff';

export type PiForkAttempt = { request?: PiForkInput; result?: PiForkResult };

export const canRefreshPiForkAttempt = (attempt: PiForkAttempt) =>
  attempt.result !== undefined &&
  'kind' in attempt.result &&
  attempt.result.requestId === attempt.request?.requestId &&
  attempt.result.checkpointId === attempt.request.checkpointId;

export const refreshPiForkAttempt = async (
  attempt: PiForkAttempt,
  reprepare: () => Promise<PiForkPreparation>,
  newRequestId: () => string,
) => {
  if (!canRefreshPiForkAttempt(attempt))
    throw new Error('Only a verified pre-effect rejection permits a new fork request.');

  const preparation = await reprepare();

  return {
    preparation,
    request: { requestId: newRequestId(), checkpointId: preparation.checkpointId },
  };
};

type ForkState = {
  failed?: PiForkInput;
  idle: boolean;
  outdated: boolean;
  requestId: string;
  latest?: string;
};

/**
 * The fork to ask for: after a failure the same request and checkpoint, so a session the server
 * already made comes back; the first fork; and a new one once the conversation has moved on.
 */
export const nextFork = ({ failed, idle, outdated, requestId, latest }: ForkState) => {
  if (failed) return failed;

  if (!latest) return undefined;

  if (idle) return { requestId, checkpointId: latest };

  return outdated ? { requestId: crypto.randomUUID(), checkpointId: latest } : undefined;
};
