import { BACKEND_RESTART, bootState } from '@visor/shared/link/backend-restart';
import type { Boot } from '@visor/shared/link/backend-restart';
import { ApiError, errorText } from '@visor/ui/api';

export const waitForNewBoot = async (
  read: () => Promise<Boot | null | undefined>,
  before: string,
  { withinMs, timeout }: { withinMs: number; timeout: string },
) => {
  let last: unknown;

  for (let waited = 0; waited < withinMs; waited += BACKEND_RESTART.readEveryMs) {
    await new Promise((resolve) => {
      setTimeout(resolve, BACKEND_RESTART.readEveryMs);
    });

    let boot: Boot | null | undefined;

    try {
      boot = await read();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return;

      last = error;
      continue;
    }

    const state = bootState(boot, before);

    if (state.state === 'failed') throw new Error(state.error);

    if (state.state === 'back') return;
  }

  throw new Error(`${timeout}${last ? ` Last read: ${errorText(last)}` : ''}`);
};
