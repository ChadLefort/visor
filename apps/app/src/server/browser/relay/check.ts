import { randomBytes } from 'node:crypto';

import {
  PANE_CHECK_PATH,
  PANE_CHECK_WAIT_MS,
  type PaneSeen,
} from '@visor/shared/browser-pane-check';

import { connect } from '@/server/browser/cdp';
import type { Target } from '@/server/browser/desktop';

/**
 * Tells which view a CDP target is: the target is sent to a one-time check address, and the
 * desktop host reports the first view it saw try it, with the partition that view was made with.
 */
export const createPaneChecks = ({
  origin,
  waitMs = PANE_CHECK_WAIT_MS,
}: {
  origin: string;
  waitMs?: number;
}) => {
  const waits = new Map<string, (seen?: PaneSeen) => void>();

  const reported = (nonce: string, signal: AbortSignal) =>
    new Promise<PaneSeen | undefined>((resolve) => {
      const done = (seen?: PaneSeen) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
        waits.delete(nonce);
        resolve(seen);
      };

      const stop = () => done();
      const timer = setTimeout(stop, waitMs);

      signal.addEventListener('abort', stop, { once: true });
      waits.set(nonce, done);
    });

  return {
    admit: async (target: Target, partition: string, signal: AbortSignal) => {
      const nonce = randomBytes(16).toString('hex');
      const seen = reported(nonce, signal);
      const cdp = await connect(target.debuggerUrl, signal).catch(() => undefined);

      if (!cdp) {
        waits.get(nonce)?.();

        return false;
      }

      try {
        // The check address answers 204, which never commits, so Chrome's answer is an error
        // either way and only the host's report counts.
        cdp.send('Page.navigate', { url: `${origin}${PANE_CHECK_PATH}/${nonce}` }).catch(() => {});

        return (await seen)?.partition === partition;
      } finally {
        cdp.close();
      }
    },
    /** The host's report; one for a nonce nobody waits for any more is ignored. */
    seen: (report: PaneSeen) => {
      waits.get(report.nonce)?.(report);
    },
  };
};
