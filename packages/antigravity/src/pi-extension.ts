import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { antigravityProvider, antigravityRuntime } from './provider';
import { serveAntigravityUsage } from './usage-api';

/**
 * Antigravity in Pi, as Visor runs it: Pi's tools only, Antigravity's own refused, and its usage on
 * a channel a statusline can ask. Pi runs beside a browser, so Google's sign-in opens there.
 */
export default (pi: ExtensionAPI) => {
  pi.registerProvider(antigravityProvider({ manualSignIn: false }));

  const stopServing = serveAntigravityUsage(pi.events);

  pi.on('session_shutdown', async (_event, ctx) => {
    stopServing();
    await antigravityRuntime.closeSession(ctx.sessionManager.getSessionId());
  });
};
