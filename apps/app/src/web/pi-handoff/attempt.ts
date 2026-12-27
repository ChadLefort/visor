import type { PiForkInput, PiForkResult } from '@visor/shared/chats/pi-handoff';

type PiForkAttempt = { request?: PiForkInput; result?: PiForkResult };

export const canRefreshPiForkAttempt = (attempt: PiForkAttempt) =>
  attempt.result !== undefined &&
  'kind' in attempt.result &&
  attempt.result.requestId === attempt.request?.requestId &&
  attempt.result.checkpointId === attempt.request.checkpointId;

type ForkState = {
  failed?: PiForkInput;
  idle: boolean;
  outdated: boolean;
  requestId: string;
  latest?: string;
};

export const nextFork = ({ failed, idle, outdated, requestId, latest }: ForkState) => {
  if (failed) return failed;

  if (!latest) return undefined;

  if (idle) return { requestId, checkpointId: latest };

  return outdated ? { requestId: crypto.randomUUID(), checkpointId: latest } : undefined;
};
