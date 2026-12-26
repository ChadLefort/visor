import { PRESENCE_EVERY_MS } from '@visor/shared/notifications/push';
import { hc } from 'hono/client';
import { use, useEffect, useEffectEvent } from 'react';
import { useStore } from 'zustand';

import type { PushApp } from '~/server/push/route';
import { useFramedInstance } from '~/web/instances/frame';
import { PaneContext } from '~/web/panes/window/pane-window';
import { usePaneCovered } from '~/web/panes/window/usePaneCovered';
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

export const usePresence = (enabled: boolean) => {
  const { id: pane = '', current = true } = use(PaneContext) ?? {};
  const [key] = useSelectedTicket();
  const notifies = useStore(preferences, (state) => state.notifications);

  const covered = usePaneCovered();

  // Behind another instance's frame, the conversation here isn't what's being looked at.
  const framed = useFramedInstance() !== null;
  const conversation = framed || covered ? undefined : key;

  // oxlint-disable-next-line visor/comments -- the server hears of the window's alerts from one pane, and counts the pages that report
  const reports = current || conversation !== undefined;

  const report = useEffectEvent((viewed: string | undefined, keepalive: boolean) => {
    const alerts = notifies && pushSupport() && Notification.permission === 'granted';

    void api.push.presence
      .$post(
        {
          json: {
            page: pageId(pane),
            ...(viewed ? { conversation: viewed } : {}),
            ...(alerts ? { alerts } : {}),
          },
        },
        { init: { keepalive } },
      )
      // Chrome keeps a request whose answer is never read alive for as long as the page lives.
      .then((response) => response.body?.cancel())
      .catch(() => {});
  });

  // oxlint-disable-next-line visor/comments -- the server goes on counting a chat as in view for 45 seconds after its last report
  const leave = useEffectEvent(() => {
    if (enabled && conversation) report(undefined, true);
  });

  useEffect(() => () => leave(), []);

  useEffect(() => {
    if (!enabled) return undefined;

    const send = (keepalive = false) =>
      report(document.visibilityState === 'visible' ? conversation : undefined, keepalive);

    const change = () => send(document.visibilityState === 'hidden');

    send();

    if (!reports) return undefined;

    const timer = setInterval(send, PRESENCE_EVERY_MS);

    document.addEventListener('visibilitychange', change);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', change);
    };
  }, [conversation, enabled, notifies, pane, reports]);
};
