import { hc } from 'hono/client';
import { useEffect } from 'react';

import type { PushApp } from '@/server/push/route';
import { useFramedInstance } from '@/web/instances/frame';
import { useSelectedTicket } from '@/web/router/workspace-state';
import { inDesktopApp } from '@/web/shared/desktop-bridge';

const api = hc<PushApp>('/api');

// Often enough that the backend's 45 seconds never runs out while the page is open.
const EVERY_MS = 20_000;

const PAGE = crypto.randomUUID();

// Only the desktop app's own window, not another instance's page framed inside it, which would
// otherwise keep that instance quiet on the phone too.
const inDesktopWindow = () => window.top === window && inDesktopApp();

/**
 * Tells this instance what this page shows, so the phone isn't pushed about the conversation in
 * view, or about anything while this instance's desktop app is in front.
 */
export const usePresence = () => {
  const [key] = useSelectedTicket();
  // Behind another instance's frame, the conversation here isn't what's being looked at.
  const conversation = useFramedInstance() === null ? key : undefined;

  useEffect(() => {
    const send = (keepalive = false) => {
      const shown = document.visibilityState === 'visible';

      void api.push.presence
        .$post(
          {
            json: {
              page: PAGE,
              desktopFocused: shown && inDesktopWindow() && document.hasFocus(),
              ...(shown && conversation ? { conversation } : {}),
            },
          },
          { init: { keepalive } },
        )
        // Chrome keeps a request whose answer is never read alive for as long as the page lives.
        .then((response) => response.body?.cancel())
        .catch(() => {});
    };

    // A page going away says so on its way out, rather than waiting to go stale.
    const change = () => send(document.visibilityState === 'hidden');

    send();

    const timer = setInterval(send, EVERY_MS);

    document.addEventListener('visibilitychange', change);
    window.addEventListener('focus', change);
    window.addEventListener('blur', change);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', change);
      window.removeEventListener('focus', change);
      window.removeEventListener('blur', change);
    };
  }, [conversation]);
};
