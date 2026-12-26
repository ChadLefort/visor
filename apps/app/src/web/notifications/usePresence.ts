import { PRESENCE_EVERY_MS } from '@visor/shared/notifications/push';
import { hc } from 'hono/client';
import { useEffect } from 'react';
import { useStore } from 'zustand';

import type { PushApp } from '~/server/push/route';
import { useFramedInstance } from '~/web/instances/frame';
import { tabOf } from '~/web/panes/tabs/tab-state';
import { usePaneWindow } from '~/web/panes/window/pane-window';
import { preferences } from '~/web/preferences/store';
import { useSelectedTicket } from '~/web/router/workspace-state';

import { pushSupport } from './push-subscription';

const api = hc<PushApp>('/api');

const pages = new Map<string, string>();

const pageId = (pane: string) => {
  const id = pages.get(pane) ?? crypto.randomUUID();

  pages.set(pane, id);

  return id;
};

export const usePresence = (enabled: boolean, pane: string) => {
  const [key] = useSelectedTicket();
  const notifies = useStore(preferences, (state) => state.notifications);

  const covered = usePaneWindow(({ split }) => {
    if (!split) return false;

    const { maximized } = split.layout;

    return maximized ? maximized !== pane : tabOf(split, pane)?.id !== split.tab;
  });

  // Behind another instance's frame, the conversation here isn't what's being looked at.
  const framed = useFramedInstance() !== null;
  const conversation = framed || covered ? undefined : key;

  useEffect(() => {
    if (!enabled) return undefined;

    const send = (keepalive = false) => {
      const shown = document.visibilityState === 'visible';
      const alerts = notifies && pushSupport() && Notification.permission === 'granted';

      void api.push.presence
        .$post(
          {
            json: {
              page: pageId(pane),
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
  }, [conversation, enabled, notifies, pane]);
};
