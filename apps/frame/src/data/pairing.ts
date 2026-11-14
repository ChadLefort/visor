import { FramePairSchema } from '@visor/shared/frame';

import { FrameRequestError, pairFrame } from './api';
import { retryDelay } from './stream';

/** The one-time setup code in a `#pair=<code>` fragment, when it's a valid one. */
export const pairCodeFrom = (hash: string) => {
  const code = new URLSearchParams(hash.replace(/^#/, '')).get('pair');
  const result = FramePairSchema.shape.code.safeParse(code);

  return result.success ? result.data : undefined;
};

type Pairing = {
  location: Pick<Location, 'hash' | 'pathname' | 'search'>;
  history: Pick<History, 'replaceState'>;
  pair?: (code: string) => Promise<unknown>;
  wait?: (ms: number) => Promise<void>;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Takes the setup code the kiosk opened the page with, drops it from the address and history at
 * once, and trades it for the frame's cookie. Wi-Fi comes up after the kiosk at boot, so a request
 * that never reached Visor, or reached it mid-restart, tries again; one Visor refused doesn't.
 * Answers `none` without a code.
 */
export const pairFromLocation = async ({
  location,
  history,
  pair = pairFrame,
  wait = sleep,
}: Pairing): Promise<'none' | 'paired' | 'failed'> => {
  const code = pairCodeFrom(location.hash);

  if (location.hash.includes('pair='))
    history.replaceState(null, '', `${location.pathname}${location.search}`);

  if (!code) return location.hash.includes('pair=') ? 'failed' : 'none';

  for (let attempt = 0; ; attempt++) {
    try {
      await pair(code);

      return 'paired';
    } catch (error) {
      if (error instanceof FrameRequestError && error.status !== undefined && error.status < 500)
        return 'failed';

      await wait(retryDelay(attempt));
    }
  }
};
