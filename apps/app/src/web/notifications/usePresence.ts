import { PRESENCE_EVERY_MS } from '@visor/shared/notifications/push';
import { hc } from 'hono/client';
import { useEffect } from 'react';
import { useStore } from 'zustand';

import type { PushApp } from '~/server/push/route';
import { useFramedInstance } from '~/web/instances/frame';
import { preferences } from '~/web/preferences/store';
import { useSelectedTicket } from '~/web/router/workspace-state';

import { pushSupport } from './push-subscription';

const api = hc<PushApp>('/api');

const PAGE = crypto.randomUUID();

export const usePresence = (enabled = true) => {
  const [key] = useSelectedTicket();
  const notifies = useStore(preferences, (state) => state.notifications);
  // Behind another instance's frame, the conversation here isn't what's being looked at.
  const conversation = useFramedInstance() === null ? key : undefined;

  useEffect(() => {
    if (!enabled) return undefined;

    const send = (keepalive = false) => {
      const shown = document.visibilityState === 'visible';
      const alerts = notifies && pushSupport() && Notification.permission === 'granted';

      void api.push.presence
        .$post(
          {
            json: {
              page: PAGE,
              ...(shown && conversation ? { conversation } : {}),
              ...(alerts ? { alerts } : {}),
            },
          },
          { init: { keepalive } },
        )
        // Chrome keeps a request whose answer is never read alive for as long as the page lives.
        .then((response) => response.body?.cancel())
        .catch(() => {});
    };

    const change = () => send(document.visibilityState === 'hidden');

    send();

    const timer = setInterval(send, PRESENCE_EVERY_MS);

    document.addEventListener('visibilitychange', change);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', change);
    };
  }, [conversation, enabled, notifies]);
};
