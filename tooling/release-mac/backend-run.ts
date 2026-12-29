import { constants } from 'node:os';

import type { capture } from '@visor/app/src/lib/processes/capture';

const RETRY_MS = 100;

export const firstAnswer = async (
  url: string,
  run: ReturnType<typeof capture>,
  deadline: number,
) => {
  let exited = false;

  const ended = () => {
    exited = true;
  };

  void run.then(ended, ended);

  while (!exited && Date.now() < deadline) {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(Math.max(deadline - Date.now(), 1)),
    }).catch(() => undefined);

    if (response) {
      await response.body?.cancel();

      return response.status;
    }

    await Bun.sleep(RETRY_MS);
  }

  return undefined;
};

const SIGNALS = ['SIGINT', 'SIGTERM'] as const;

// oxlint-disable-next-line visor/comments -- a terminal's Ctrl-C reaches only its own process group
/**
 * The backend runs in its own process group, so a check stopped by Ctrl-C would leave it running
 * from a folder that's about to be deleted. Until released, a signal cleans up first and then exits
 * as the signal would have.
 */
export const stopOnSignals = (cleanUp: () => Promise<void>) => {
  let stopping = false;

  const handlers = SIGNALS.map((signal) => {
    const handler = () => {
      if (stopping) return;

      stopping = true;
      void cleanUp().finally(() => process.exit(128 + constants.signals[signal]));
    };

    process.on(signal, handler);

    return () => process.off(signal, handler);
  });

  return () => {
    for (const remove of handlers) remove();
  };
};
