import { getLogger } from '@logtape/logtape';
import type { BackendStatus } from '@visor/shared/link/link';

const logger = getLogger(['visor', 'backend']);

export type BackendRestart = {
  status: () => BackendStatus;
  request: (bootId: unknown) => BackendStatus;
};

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
    } catch (error) {
      // The drain closed every listener, so a process that can't replace itself has nothing left to do.
      logger.fatal('Backend drained but could not replace itself: {reason}', {
        reason: error instanceof Error ? error.message : 'unknown error',
      });
      (options.exit ?? process.exit)(1);
    }
  };

  return {
    status,
    request: (expected) => {
      if (!options.available()) throw new Error('Restart is unavailable in this build.');

      if (expected !== bootId) {
        throw new Error('This backend has changed. Refresh before restarting it.');
      }

      if (restarting) return status();

      restarting = true;

      if (options.schedule) options.schedule(restart);
      else setTimeout(() => void restart(), 500);

      return status();
    },
  };
};
