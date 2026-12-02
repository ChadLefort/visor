import { isNoticePath } from '@visor/shared/notices';
import type { NoticeTarget } from '@visor/shared/notices';
import { PUSH_NOTICES_PATH, ShownNoticeSchema } from '@visor/shared/push';
import { toast } from '@visor/ui/toast';
import { useEffect, useEffectEvent } from 'react';
import { useStore } from 'zustand';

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

const openNotices = (kind: Kind, open: (target: NoticeTarget) => void) => {
  const source = new EventSource(`${PUSH_NOTICES_PATH}${kind === 'desktop' ? '?desktop=1' : ''}`);

  source.addEventListener('notice', (event) => {
    const notice = shownNotice(event.data);

    if (!notice || !isNoticePath(notice.path)) return;

    const { instance } = notice;

    // oxlint-disable-next-line visor/comments
    // Only the desktop app can switch to the instance a linked notice came from.
    if (kind === 'browser' && (instance || !inBackground())) return;

    deliverBrowserNotification(
      {
        id: instance ? `${instance.url} ${notice.tag}` : notice.tag,
        title: instance ? `${instance.name} · ${notice.title}` : notice.title,
        body: notice.body || undefined,
        target: { path: notice.path, ...(instance ? { instance: instance.url } : {}) },
      },
      () => open({ path: notice.path }),
    ).catch(() => toast.error("Couldn't show a system notification"));
  });

  return () => source.close();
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
