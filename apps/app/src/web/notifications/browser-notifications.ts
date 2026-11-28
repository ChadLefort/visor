import { type NoticeTarget, notificationUrl } from '@visor/shared/notices';
import { NOTIFICATION_ICON } from '@visor/shared/web-shell';

import { desktopBridge } from '~/web/shared/desktop-bridge';

/** A notice as the system shows it: a ticket's, or a reminder's with its own body. */
export type SystemNotice = { id: string; title: string; body?: string; target: NoticeTarget };

const TASK_BODY = 'Open Visor to review this task.';

export type NotificationDelivery = { close: () => void };

const browserNotificationSupport = () =>
  typeof window !== 'undefined' && window.isSecureContext && 'Notification' in window;

export const nativeNotificationSupport = () => Boolean(desktopBridge()?.capabilities.notifications);

export const systemNotificationSupport = () =>
  nativeNotificationSupport() || browserNotificationSupport();

export const deliverBrowserNotification = async (
  notice: SystemNotice,
  onOpen: () => void,
): Promise<NotificationDelivery> => {
  const desktop = desktopBridge();

  if (desktop?.capabilities.notifications) {
    const accepted = desktop.notify({
      id: notice.id,
      title: notice.title,
      body: notice.body ?? TASK_BODY,
      target: notice.target,
    });

    if (!accepted) throw new Error('Native notification was not accepted.');

    return { close: () => desktop.dismissNotification(notice.id) };
  }

  const registration = await navigator.serviceWorker?.getRegistration();

  const options: NotificationOptions = {
    body: notice.body ?? TASK_BODY,
    tag: notice.id,
    icon: NOTIFICATION_ICON,
    data: { url: 'path' in notice.target ? notice.target.path : notificationUrl(notice.target) },
  };

  if (registration?.active) {
    await registration.showNotification(notice.title, options);

    return {
      close: () => {
        void registration
          .getNotifications({ tag: notice.id })
          .then((notifications) => {
            for (const notification of notifications) notification.close();
          })
          .catch(() => {});
      },
    };
  }

  const notification = new Notification(notice.title, options);

  notification.onclick = () => {
    notification.close();
    window.focus();
    onOpen();
  };

  return { close: () => notification.close() };
};
