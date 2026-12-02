import { PRESENCE_EVERY_MS } from '@visor/shared/push';
import { hc } from 'hono/client';
import { useEffect } from 'react';
import { useStore } from 'zustand';

import type { PushApp } from '~/server/push/route';
import { useFramedInstance } from '~/web/instances/frame';
import { preferences } from '~/web/preferences/store';
import { useSelectedTicket } from '~/web/router/workspace-state';
import { desktopBridge } from '~/web/shared/desktop-bridge';

const api = hc<PushApp>('/api');

const PAGE = crypto.randomUUID();

// oxlint-disable-next-line visor/comments
// Only the desktop app's own page can notify, and only once macOS allows it.
const desktopNotifies = async () => {
  const desktop = desktopBridge();

  if (!desktop?.capabilities.notifications || !desktop.notificationPermission) return false;

  return (await desktop.notificationPermission().catch(() => 'unavailable')) === 'granted';
};

export const usePresence = () => {
  const [key] = useSelectedTicket();
  // Behind another instance's frame, the conversation here isn't what's being looked at.
  const conversation = useFramedInstance() === null ? key : undefined;
  const notifications = useStore(preferences, (state) => state.notifications);

  useEffect(() => {
    const send = async (keepalive = false) => {
      const shown = document.visibilityState === 'visible';
      const notifies = notifications && (await desktopNotifies());

      void api.push.presence
        .$post(
          {
            json: {
              page: PAGE,
              ...(shown && conversation ? { conversation } : {}),
              ...(notifies ? { notifies } : {}),
            },
          },
          { init: { keepalive } },
        )
        // Chrome keeps a request whose answer is never read alive for as long as the page lives.
        .then((response) => response.body?.cancel())
        .catch(() => {});
    };

    const change = () => void send(document.visibilityState === 'hidden');

    void send();

    const timer = setInterval(() => void send(), PRESENCE_EVERY_MS);

    document.addEventListener('visibilitychange', change);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', change);
    };
  }, [conversation, notifications]);
};
