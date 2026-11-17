import { getLogger } from '@logtape/logtape';
import type { BackendStatus } from '@visor/shared/link';
import { WorkflowControlError } from '@visor/shared/responses';

const logger = getLogger(['visor', 'backend']);

export type BackendRestart = {
  status: () => BackendStatus;
  request: (bootId: unknown) => BackendStatus;
};

export const restartUnavailable = () =>
  new WorkflowControlError(
    'unavailable',
    'Restart is unavailable on this instance. Update Visor or restart it locally.',
  );

export const createBackendRestart = (options: {
  available: () => boolean;
  close: () => Promise<void>;
  replace: () => void;
  schedule?: (restart: () => Promise<void>) => void;
  exit?: (code: number) => void;
}): BackendRestart => {
  const bootId = crypto.randomUUID();
  let restarting = false;
  let error: string | undefined;

  const status = (): BackendStatus => ({
    bootId,
    available: options.available(),
    restarting,
    ...(error ? { error } : {}),
  });

  const restart = async () => {
    try {
      await options.close();
    } catch {
      // A failed drain keeps ownership, so this process stays to report it.
      error = 'Backend could not restart safely. Check its logs before trying again.';
      logger.error(error);

      return;
    }

    try {
      options.replace();
    } catch (failure) {
      // The drain closed every listener, so a process that can't replace itself has nothing left to do.
      logger.fatal('Backend drained but could not replace itself: {reason}', {
        reason: failure instanceof Error ? failure.message : 'unknown error',
      });
      (options.exit ?? process.exit)(1);
    }
  };

  return {
    status,
    request: (expected) => {
      if (!options.available()) throw restartUnavailable();

      if (expected !== bootId)
        throw new WorkflowControlError(
          'invalid-request',
          'This backend has changed. Refresh before restarting it.',
        );

      if (restarting) return status();

      restarting = true;

      if (options.schedule) options.schedule(restart);
      else setTimeout(() => void restart(), 500);

      return status();
    },
  };
};
