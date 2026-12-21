import { randomBytes } from 'node:crypto';

import { openCdp } from '~/server/browser/cdp';
import type { Target } from '~/server/browser/desktop';

import { PANE_CHECK_WAIT_MS, paneCheckUrl } from './pane-check';
import type { PaneSeen } from './pane-check';

export const createPaneChecks = (origin: string) => {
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
      const timer = setTimeout(stop, PANE_CHECK_WAIT_MS);

      signal.addEventListener('abort', stop, { once: true });
      waits.set(nonce, done);

      if (signal.aborted) stop();
    });

  return {
    admit: async (target: Target, partition: string, signal: AbortSignal) => {
      const handle = target.connect ?? target.debuggerUrl;
      const cdp = handle ? await openCdp(handle, signal).catch(() => undefined) : undefined;

      if (!cdp) return false;

      try {
        const nonce = randomBytes(16).toString('hex');
        const seen = reported(nonce, signal);

        // The check address answers 204, which never commits, so Chrome's answer is an error
        // either way and only the host's report counts.
        cdp.send('Page.navigate', { url: paneCheckUrl(origin, nonce) }).catch(() => {});

        return (await seen)?.partition === partition;
      } finally {
        cdp.close();
      }
    },
    seen: (report: PaneSeen) => {
      waits.get(report.nonce)?.(report);
    },
  };
};
