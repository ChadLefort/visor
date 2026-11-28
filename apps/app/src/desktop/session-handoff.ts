import { launchShownScript } from '@/web/pwa/launch-protocol';

import { ownedOrigin } from './navigation';

/**
 * Holds the page's session read until the window has signed it in. `launchShown` is when the
 * window began its launch intro, so the page's own intro carries on from there.
 */
export const desktopSessionPreload = (origin: string, launchShown?: number) => {
  const exact = ownedOrigin(`${origin}/`);

  // `self.origin` is the document's own, "null" for an opaque, CSP-sandboxed page at this address.
  return `(() => {
    if (window !== window.top || self.origin !== ${JSON.stringify(exact)}) return;
    ${launchShown === undefined ? '' : launchShownScript(launchShown)}
    let finish;
    const ready = new Promise(resolve => { finish = resolve; });
    const timer = setTimeout(() => finish(), 8000);
    Object.defineProperty(window, '__durableLocalLaunch', { value: {
      ready,
      complete: () => { clearTimeout(timer); finish(); }
    } });
  })();`;
};

export const desktopSessionDelivery = (origin: string, claim?: string) => {
  const exact = ownedOrigin(`${origin}/`);

  if (claim !== undefined && !/^[A-Za-z0-9_-]{64}$/.test(claim))
    throw new Error('Desktop sign-in is unavailable.');

  // A page that read its session before this script could hold it back (Linux injects it late)
  // reloads once signed in, to show the signed-in app.
  return `void (async () => {
    if (window !== window.top || self.origin !== ${JSON.stringify(exact)}) return;
    let signedIn = false;
    try {
      ${
        claim
          ? `signedIn = (await fetch('/api/auth/local-launch', {
        method: 'POST', credentials: 'same-origin', redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claim: ${JSON.stringify(claim)} }),
        signal: AbortSignal.timeout(5000)
      })).ok;`
          : ''
      }
    } catch {} finally {
      const launch = window.__durableLocalLaunch;
      launch?.complete();
      if (signedIn && launch && !launch.waited) location.reload();
    }
  })();`;
};

export const createDesktopSessionDelivery = (options: {
  origin: string;
  claimSession: () => Promise<{ claim: string }>;
  execute: (script: string) => void;
}) => {
  let attempted = false;
  let delivering = false;

  return async (url: unknown) => {
    if (typeof url !== 'string') return;

    try {
      if (new URL(url).origin !== options.origin) return;
    } catch {
      return;
    }

    if (delivering) return;

    if (attempted) {
      options.execute(desktopSessionDelivery(options.origin));

      return;
    }

    attempted = true;
    delivering = true;

    try {
      const { claim } = await options.claimSession();

      options.execute(desktopSessionDelivery(options.origin, claim));
    } catch {
      options.execute(desktopSessionDelivery(options.origin));
    } finally {
      delivering = false;
    }
  };
};
