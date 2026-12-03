import { isNoticePath } from '@visor/shared/notifications/notices';
import type { NoticeTarget } from '@visor/shared/notifications/notices';
import { PUSH_NOTICES_PATH, ShownNoticeSchema } from '@visor/shared/notifications/push';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';
import { useEffect, useEffectEvent } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import type { PushApp } from '~/server/push/route';
import { preferences } from '~/web/preferences/store';
import { desktopBridge } from '~/web/shared/desktop-bridge';

import { deliverBrowserNotification, systemNotificationSupport } from './browser-notifications';
import { pushSupport } from './push-subscription';

// oxlint-disable-next-line visor/comments
// The desktop app shows every notice once macOS allows it, and the server leaves the phone alone
// while it listens. A browser that can't take Web Push shows them while it's in the background.
const listening = async () => {
  const desktop = desktopBridge();

  if (desktop?.capabilities.notifications) {
    const permission = await desktop.notificationPermission?.().catch(() => undefined);

    return permission === 'granted' ? 'desktop' : undefined;
  }

  return !pushSupport() && systemNotificationSupport() && Notification.permission === 'granted'
    ? 'browser'
    : undefined;
};

const shownNotice = (data: unknown) => {
  try {
    return ShownNoticeSchema.safeParse(JSON.parse(String(data))).data;
  } catch {
    return undefined;
  }
};

const inBackground = () => !(document.visibilityState === 'visible' && document.hasFocus());

type Kind = NonNullable<Awaited<ReturnType<typeof listening>>>;

// oxlint-disable-next-line visor/comments
// EventSource gives up for good on an answer other than 200, as while the backend restarts.
const RETRY_MS = 5000;

const api = hc<PushApp>('/api');

export const reportDismissed = (ids: string[]) =>
  api.push.dismissed
    .$post({ json: { ids } })
    .then((response) => response.body?.cancel())
    .catch(() => {});

const WithdrawnSchema = z.object({ ids: z.array(z.string()) });

const withdrawnIds = (data: unknown) => {
  try {
    return WithdrawnSchema.safeParse(JSON.parse(String(data))).data?.ids ?? [];
  } catch {
    return [];
  }
};

const SHOWN_MAX = 200;

const openNotices = (kind: Kind, open: (target: NoticeTarget) => void) => {
  const path = `${PUSH_NOTICES_PATH}${kind === 'desktop' ? '?desktop=1' : ''}`;
  const shown = new Map<string, () => void>();
  let source: EventSource;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const keep = (id: string, close: () => void) => {
    shown.delete(id);
    shown.set(id, close);

    for (const old of shown.keys()) if (shown.size > SHOWN_MAX) shown.delete(old);
  };

  // oxlint-disable-next-line visor/comments
  // The Mac app's helper can take away any notification it showed this session, including ones
  // from before the page last loaded.
  const onWithdraw = (event: MessageEvent<unknown>) => {
    for (const id of withdrawnIds(event.data)) {
      if (kind === 'desktop') desktopBridge()?.dismissNotification(id);
      else shown.get(id)?.();

      shown.delete(id);
    }
  };

  const onNotice = (event: MessageEvent<unknown>) => {
    const notice = shownNotice(event.data);

    if (!notice || !isNoticePath(notice.path)) return;

    const { instance } = notice;

    // oxlint-disable-next-line visor/comments
    // Only the desktop app can switch to the instance a linked notice came from.
    if (kind === 'browser' && (instance || !inBackground())) return;

    const id = instance ? `${instance.url} ${notice.tag}` : notice.tag;

    deliverBrowserNotification(
      {
        id,
        title: instance ? `${instance.name} · ${notice.title}` : notice.title,
        body: notice.body || undefined,
        target: { path: notice.path, ...(instance ? { instance: instance.url } : {}) },
      },
      () => {
        open({ path: notice.path });
        void reportDismissed([id]);
      },
    )
      .then((close) => keep(id, close))
      .catch(() => toast.error("Couldn't show a system notification"));
  };

  const connect = () => {
    source = new EventSource(path);
    source.addEventListener('notice', onNotice);
    source.addEventListener('withdraw', onWithdraw);
    source.addEventListener('error', () => {
      if (source.readyState === EventSource.CLOSED) retry = setTimeout(connect, RETRY_MS);
    });
  };

  connect();

  return () => {
    clearTimeout(retry);
    source.close();
  };
};

export const useNoticeStream = (open: (target: NoticeTarget) => void) => {
  const enabled = useStore(preferences, (state) => state.notifications);
  const onOpen = useEffectEvent(open);

  useEffect(() => {
    if (!enabled) return;

    let close = () => {};
    let current = true;

    void listening().then((kind) => {
      if (current && kind) close = openNotices(kind, onOpen);
    });

    return () => {
      current = false;
      close();
    };
  }, [enabled]);
};
