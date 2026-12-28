import { getLogger } from '@logtape/logtape';
import type { BackendStatus } from '@visor/shared/link/link';

const logger = getLogger(['visor', 'backend']);

// oxlint-disable-next-line visor/comments -- Bun's server.stop(true) cuts open connections at once.
// The drain stops every listener with stop(true), so the restart waits for the response to this
// request to reach the client. A graceful stop would wait on open event streams.
const RESPONSE_FLUSH_MS = 500;

// oxlint-disable-next-line visor/comments -- clients read an update's progress once a second
// So every open page hears that the install is next before this backend goes quiet.
const INSTALL_NOTICE_MS = 1500;

export type BackendRestart = {
  status: () => BackendStatus;
  request: (bootId: unknown) => BackendStatus;
  swap: (install: () => Promise<void>) => void;
};

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'unknown error');

export const createBackendRestart = (options: {
  available: () => boolean;
  close: () => Promise<void>;
  replace: (failure?: string) => void;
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

  const restart = async (install?: () => Promise<void>) => {
    try {
      await options.close();
    } catch {
      // A failed drain keeps ownership, so this process stays to report it.
      error = 'Backend could not restart safely. Check its logs before trying again.';
      logger.error(error);

      return;
    }

    const failure = await install?.().then(() => undefined, reasonOf);

    try {
      options.replace(failure);
    } catch (error) {
      logger.fatal('Backend drained but could not replace itself: {reason}', {
        reason: reasonOf(error),
      });
      (options.exit ?? process.exit)(1);
    }
  };

  const begin = (install?: () => Promise<void>) => {
    const run = () => restart(install);

    restarting = true;

    if (options.schedule) options.schedule(run);
    else setTimeout(() => void run(), install ? INSTALL_NOTICE_MS : RESPONSE_FLUSH_MS);
  };

  return {
    status,
    request: (expected) => {
      if (!options.available()) throw new Error('Restart is unavailable in this build.');

      if (expected !== bootId) {
        throw new Error('This backend has changed. Refresh before restarting it.');
      }

      if (!restarting) begin();

      return status();
    },
    swap: (install) => {
      if (restarting) throw new Error('Visor is restarting already.');

      begin(install);
    },
  };
};
