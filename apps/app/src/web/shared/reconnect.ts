import { ApiError, errorText } from '@visor/ui/api';

type Boot = { bootId: string; restarting: boolean; error?: string };

const READ_EVERY_MS = 1500;
const WITHIN_MS = 90_000;

/**
 * Reads a backend every second and a half until it answers from a new boot. A read that fails is
 * the restart in progress; a refused sign-in is a new start too, one whose sign-ins changed. The
 * last failure goes in `timeout`'s message if it never comes back.
 */
export const waitForNewBoot = async (
  read: () => Promise<Boot | null | undefined>,
  before: string,
  timeout: string,
) => {
  let last: unknown;

  for (let waited = 0; waited < WITHIN_MS; waited += READ_EVERY_MS) {
    await new Promise((resolve) => setTimeout(resolve, READ_EVERY_MS));

    let boot: Boot | null | undefined;

    try {
      boot = await read();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return;

      last = error;
      continue;
    }

    if (boot?.error) throw new Error(boot.error);

    if (boot && boot.bootId !== before && !boot.restarting) return;
  }

  throw new Error(`${timeout}${last ? ` Last read: ${errorText(last)}` : ''}`);
};
