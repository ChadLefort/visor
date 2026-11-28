import { useRouter } from '@tanstack/react-router';
import { isReminderPath } from '@visor/shared/needs-you-calendar';
import type { NoticeTarget } from '@visor/shared/notices';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import { INSTANCE_QUERY, WORKER_MESSAGE } from '@visor/shared/web-shell';
import { useEffect, useEffectEvent, useRef } from 'react';

import { framable, installedApp, resumeInstance, showInstance } from '@/web/instances/frame';
import { type InstanceChoice, useListedInstances } from '@/web/instances/useInstances';
import { useSelectedTicket } from '@/web/router/workspace-state';
import { desktopBridge } from '@/web/shared/desktop-bridge';

// Another instance's page from one of its notices: inside the installed app, or in this tab.
const openInstancePage = (href: string, instances: InstanceChoice[]) => {
  const target = URL.canParse(href) ? new URL(href) : undefined;

  if (!target || !instances.some((instance) => instance.url === target.origin)) return;

  // Through the timer that gives up on it, so an unreachable one reaches the recovery screen.
  if (installedApp() && framable(target.origin))
    resumeInstance(target.origin, `${target.pathname}${target.search}`);
  else window.location.assign(target.href);
};

const messageField = (event: MessageEvent<unknown>, type: string, field: string) => {
  const { data } = event;

  if (
    event.origin !== location.origin ||
    !(event.source instanceof ServiceWorker) ||
    !data ||
    typeof data !== 'object' ||
    !('type' in data) ||
    data.type !== type ||
    !(field in data)
  )
    return undefined;

  const value: unknown = (data as Record<string, unknown>)[field];

  return typeof value === 'string' ? value : undefined;
};

// A ticket or a reminder's page the service worker asks the open app to show.
const workerTarget = (event: MessageEvent<unknown>): NoticeTarget | undefined => {
  const ticket = messageField(event, WORKER_MESSAGE.ticket, 'ticket');
  const path = messageField(event, WORKER_MESSAGE.page, 'path');

  if (ticket) return { ticket };

  return path ? { path } : undefined;
};

// Opens a ticket, or a reminder's event or todo, from the notification list, a service worker
// click or a native notification, closing another instance shown in front of this one first.
export const useOpenNotification = () => {
  const [, select] = useSelectedTicket();
  const router = useRouter();

  return (target: NoticeTarget) => {
    if ('path' in target) {
      if (!isReminderPath(target.path)) return;

      showInstance(null);
      router.history.push(target.path);

      return;
    }

    if (!isTaskKey(target.ticket)) return;

    showInstance(null);
    select(target.ticket);
  };
};

// At the root, so a tap works from Settings too, where the workspace isn't mounted.
export const NotificationListener = () => {
  const open = useOpenNotification();
  const instances = useListedInstances();
  const router = useRouter();
  const onOpen = useEffectEvent((target: NoticeTarget) => open(target));
  const onInstance = useEffectEvent((href: string) => openInstancePage(href, instances));

  // The service worker opens the app with `?instance=` when a notice from another instance is
  // tapped while the app isn't running; it's shown once the instance list has loaded.
  const launched = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (launched.current === undefined)
      launched.current = new URLSearchParams(window.location.search).get(INSTANCE_QUERY);

    const href = launched.current;

    if (!href || !instances.length) return;

    launched.current = null;
    openInstancePage(href, instances);
    router.history.replace(window.location.pathname);
  }, [instances, router]);

  // The desktop app comes home with `?open=` when a notification is clicked while another
  // instance is in the window.
  useEffect(() => {
    const ticket = new URLSearchParams(window.location.search).get('open');

    if (!ticket) return;

    router.history.replace(window.location.pathname);
    onOpen({ ticket });
  }, [router]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<unknown>) => {
      const target = workerTarget(event);
      const page = messageField(event, WORKER_MESSAGE.instance, 'url');

      if (target) onOpen(target);

      if (page) onInstance(page);
    };

    navigator.serviceWorker?.addEventListener('message', onMessage);

    const stopDesktop = desktopBridge()?.onNavigate((target) => onOpen(target));

    return () => {
      navigator.serviceWorker?.removeEventListener('message', onMessage);
      stopDesktop?.();
    };
  }, []);

  return null;
};
