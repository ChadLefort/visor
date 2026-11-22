import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import {
  calendarInput,
  calendarNeedPath,
  createReminderQueue,
} from '@visor/shared/needs-you-calendar';
import { newNotices, type NoticeTarget, taskNotices } from '@visor/shared/notices';
import { call, errorText } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';
import { hc } from 'hono/client';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';

import type { NoticesApp } from '@/server/notices/route';
import { updateDashboard } from '@/web/data/update-dashboard';
import { preferences } from '@/web/preferences/store';
import { desktopBridge, useDesktopBridge } from '@/web/shared/desktop-bridge';
import { browserTimeZone } from '@/web/shared/time-zone';
import { useNow } from '@/web/shared/useNow';

import {
  deliverBrowserNotification,
  nativeNotificationSupport,
  type NotificationDelivery,
  type SystemNotice,
  systemNotificationSupport,
} from './browser-notifications';
import { pushSupport, subscribePush, unsubscribePush } from './push-subscription';

// The reason system notifications can't be turned on, or an empty string once they're allowed.
const requestPermission = async () => {
  try {
    const desktop = desktopBridge();

    const permission = desktop?.capabilities.notifications
      ? await desktop.requestNotificationPermission()
      : await Notification.requestPermission();

    if (permission !== 'granted')
      return 'Notifications are not allowed. You can change this in browser or system settings.';
  } catch {
    return 'Notification permission could not be requested. Use this list to open tasks.';
  }

  return '';
};

const canDeliver = () => {
  if (!systemNotificationSupport()) return false;

  if (!nativeNotificationSupport() && Notification.permission !== 'granted') return false;

  return !(document.visibilityState === 'visible' && document.hasFocus());
};

type Deliveries = Map<string, NotificationDelivery>;

const closeUnwanted = (deliveries: Deliveries, wanted: Set<string>) => {
  for (const [id, delivery] of deliveries) {
    if (!wanted.has(id)) {
      delivery.close();
      deliveries.delete(id);
    }
  }
};

type DeliverOptions = {
  wanted: RefObject<Set<string>>;
  deliveries: Deliveries;
  open: RefObject<(target: NoticeTarget) => void>;
};

const deliver = (notices: SystemNotice[], { wanted, deliveries, open }: DeliverOptions) => {
  for (const notice of notices) {
    void deliverBrowserNotification(notice, () => open.current(notice.target))
      .then((delivery) => {
        if (!wanted.current.has(notice.id)) delivery.close();
        else deliveries.set(notice.id, delivery);
      })
      .catch(() => {
        if (wanted.current.has(notice.id))
          toast.error("Couldn't show a system notification", {
            detail: 'Notifications are still listed here.',
          });
      });
  }
};

// Renews this browser's push subscription each time the app opens, so the server can reach it.
const usePushSubscription = (enabled: boolean) => {
  const [pushed, setPushed] = useState(false);

  useEffect(() => {
    if (!enabled || !pushSupport() || Notification.permission !== 'granted') return;

    let current = true;

    void subscribePush()
      .then(() => {
        if (current) setPushed(true);
      })
      .catch(() => {});

    return () => {
      current = false;
      setPushed(false);
    };
  }, [enabled]);

  return pushed;
};

const enablePreference = async (setError: (error: string) => void) => {
  if (!systemNotificationSupport()) {
    setError('System notifications are unavailable here. Use this list to open tasks.');

    return;
  }

  const problem = await requestPermission();

  if (problem) {
    setError(problem);

    return;
  }

  // Safari subscribes only right after the tap that allowed notifications.
  if (pushSupport())
    await subscribePush().catch((error: unknown) =>
      toast.error("Couldn't sign this device up for notifications while Visor is closed", {
        detail: `They still show while it's open. ${errorText(error)}`,
      }),
    );

  preferences.setState({ notifications: true });

  return true;
};

export const useNotificationPreference = () => {
  const enabled = useStore(preferences, (state) => state.notifications);
  const native = Boolean(useDesktopBridge()?.capabilities.notifications);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const pushed = usePushSubscription(enabled);

  const enable = async () => {
    setError('');
    setPending(true);

    return enablePreference(setError)
      .catch((failure: unknown) => {
        toast.error("Couldn't turn on notifications", { error: failure });

        return false;
      })
      .finally(() => setPending(false));
  };

  const toggle = async () => {
    if (!enabled) {
      await enable();

      return;
    }

    setError('');

    if (pushSupport()) {
      try {
        await unsubscribePush();
      } catch (failure) {
        toast.error("Couldn't stop notifications on this device while Visor is closed", {
          error: failure,
        });

        return;
      }
    }

    preferences.setState({ notifications: false });
  };

  return { enabled, pushed, error, toggle, enable, pending, native };
};

const api = hc<NoticesApp>('/api');

/** Clears the listed notices on every device; one comes back when its ticket needs you again. */
export const useClearNotices = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (ids: string[]) => call(api.notifications.clear.$post({ json: { ids } })),
    onSuccess: (clearedNotices) => {
      updateDashboard(client, (dashboard) => ({ ...dashboard, clearedNotices }));
    },
  });
};

type ReminderQueue = ReturnType<typeof createReminderQueue>;

// Events about to start and todos that came due, as the owner's switches allow, less what this
// instance leaves to the linked leader.
const reminderNotices = (dashboard: Dashboard, now: number, queue: ReminderQueue): SystemNotice[] =>
  queue(
    calendarInput(dashboard, { now, timeZone: browserTimeZone() }),
    dashboard.reminderNotices,
  ).map((need) => ({
    id: need.id,
    title: need.target.kind === 'todo' ? `${need.title} is due` : `${need.title} · ${need.action}`,
    body: `${need.label} · ${need.reason}`,
    target: { path: calendarNeedPath(need.target) },
  }));

type SyncState = {
  initialized: RefObject<boolean>;
  seen: RefObject<Set<string>>;
  reminded: RefObject<Set<string>>;
  queue: ReminderQueue;
  enabled: boolean;
  pushed: boolean;
} & DeliverOptions;

// Shows what's new since the last dashboard and takes back what no longer needs the owner.
const syncNotices = (dashboard: Dashboard, now: number, state: SyncState) => {
  const { initialized, seen, reminded, queue, enabled, pushed, ...options } = state;
  const current = taskNotices(dashboard);
  const reminders = reminderNotices(dashboard, now, queue);
  const pending = new Set([...current, ...reminders].map((notice) => notice.id));
  const fresh = newNotices(seen.current, current);
  const freshReminders = reminders.filter((notice) => !reminded.current.has(notice.id));
  const first = !initialized.current;

  for (const notice of reminders) reminded.current.add(notice.id);

  initialized.current = true;
  // One set for the hook's life, so taking everything back at unmount reaches what's in flight.
  options.wanted.current.clear();

  if (enabled) for (const id of pending) options.wanted.current.add(id);

  closeUnwanted(options.deliveries, options.wanted.current);

  if (first || !enabled) return;

  // With push on, the server sends these even while the app is closed.
  const browser = !pushed && canDeliver();

  if (browser) deliver(fresh, options);

  // The server sends no reminder to a phone while the desktop app is in front, so the app
  // shows them itself, in front or not, as it does a ticket's notice while it's behind.
  if (browser || nativeNotificationSupport()) deliver(freshReminders, options);
};

export const useNotifications = (
  dashboard: Dashboard | undefined,
  onOpen: (target: NoticeTarget) => void,
) => {
  const { enabled, pushed, error, toggle } = useNotificationPreference();
  const now = useNow();
  const initialized = useRef(false);
  const seen = useRef(new Set<string>());
  const reminded = useRef(new Set<string>());
  // Made once, as it remembers reminders held for the linked leader.
  const [queue] = useState(createReminderQueue);
  const deliveries = useRef<Deliveries>(new Map());
  const wanted = useRef(new Set<string>());
  const open = useRef(onOpen);
  const notices = dashboard ? taskNotices(dashboard) : [];

  useEffect(() => {
    open.current = onOpen;
  }, [onOpen]);

  useEffect(() => {
    if (!dashboard) return;

    syncNotices(dashboard, now, {
      initialized,
      seen,
      reminded,
      queue,
      enabled,
      pushed,
      wanted,
      deliveries: deliveries.current,
      open,
    });
  }, [dashboard, now, enabled, pushed, queue]);

  useEffect(() => {
    const owned = deliveries.current;
    const pending = wanted.current;

    return () => {
      for (const delivery of owned.values()) delivery.close();

      owned.clear();
      pending.clear();
    };
  }, []);

  return { notices, enabled, error, toggle };
};
