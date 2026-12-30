import { isNoticePath } from '@visor/shared/notifications/notices';
import type { NoticeTarget } from '@visor/shared/notifications/notices';
import {
  NOTICE_EVENTS,
  PUSH_NOTICES_PATH,
  ShownNoticeSchema,
  WithdrawnSchema,
} from '@visor/shared/notifications/push';
import type { ShownNotice } from '@visor/shared/notifications/push';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';
import { useEffect, useEffectEvent } from 'react';
import { useStore } from 'zustand';

import type { PushApp } from '~/server/push/route';
import { jsonEvent, keepOpen } from '~/web/data/event-stream';
import { preferences } from '~/web/preferences/store';
import { desktopBridge } from '~/web/shared/desktop-bridge';

import { deliverBrowserNotification, systemNotificationSupport } from './browser-notifications';
import { pushSupport } from './push-subscription';

const listening = () => {
  if (desktopBridge()?.capabilities.notifications) return 'desktop';

  return !pushSupport() && systemNotificationSupport() && Notification.permission === 'granted'
    ? 'browser'
    : undefined;
};

const inBackground = () => !(document.visibilityState === 'visible' && document.hasFocus());

type Kind = NonNullable<ReturnType<typeof listening>>;

const api = hc<PushApp>('/api');

const reportDismissed = (ids: string[]) =>
  api.push.dismissed
    .$post({ json: { ids } })
    .then((response) => response.body?.cancel())
    .catch(() => {});

const SHOWN_MAX = 200;

const openNotices = (kind: Kind, open: (target: NoticeTarget) => void) => {
  const path = `${PUSH_NOTICES_PATH}${kind === 'desktop' ? '?desktop=1' : ''}`;
  const shown = new Map<string, () => void>();

  const keep = (id: string, close: () => void) => {
    shown.delete(id);
    shown.set(id, close);

    for (const old of shown.keys()) if (shown.size > SHOWN_MAX) shown.delete(old);
  };

  const onWithdraw = ({ ids }: { ids: string[] }) => {
    for (const id of ids) {
      shown.get(id)?.();
      shown.delete(id);
    }
  };

  const onNotice = (notice: ShownNotice) => {
    if (!isNoticePath(notice.path)) return;

    const { instance } = notice;

    if (kind === 'browser' && (instance || !inBackground())) return;

    const id = instance ? `${instance.url} ${notice.tag}` : notice.tag;

    deliverBrowserNotification(
      {
        id,
        title: instance ? `${instance.name} · ${notice.title}` : notice.title,
        body: notice.body || undefined,
        target: { path: notice.path },
      },
      () => {
        open({ path: notice.path });
        void reportDismissed([id]);
      },
    )
      .then((close) => keep(id, close))
      .catch(() => toast.error("Couldn't show a system notification"));
  };

  return keepOpen(path, [
    [NOTICE_EVENTS.notice, jsonEvent(ShownNoticeSchema, onNotice)],
    [NOTICE_EVENTS.withdraw, jsonEvent(WithdrawnSchema, onWithdraw)],
  ]);
};

export const useNoticeStream = (open: (target: NoticeTarget) => void) => {
  const enabled = useStore(preferences, (state) => state.notifications);
  const onOpen = useEffectEvent(open);

  useEffect(() => {
    if (!enabled) return;

    const kind = listening();

    return kind && openNotices(kind, onOpen);
  }, [enabled]);
};
