import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { taskNotices } from '@visor/shared/notifications/notices';
import { call, errorText } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';
import { useEffect, useState } from 'react';
import { useStore } from 'zustand';

import type { NoticesApp } from '~/server/notices/route';
import { updateDashboard } from '~/web/data/update-dashboard';
import { preferences } from '~/web/preferences/store';
import { desktopBridge, useDesktopBridge } from '~/web/shared/desktop-bridge';

import { systemNotificationSupport } from './browser-notifications';
import { pushSupport, subscribePush, unsubscribePush } from './push-subscription';

const requestPermission = async () => {
  try {
    const desktop = desktopBridge();

    const permission = desktop?.capabilities.notifications
      ? await desktop.requestNotificationPermission()
      : await Notification.requestPermission();

    if (permission !== 'granted') {
      return 'Notifications are not allowed. You can change this in browser or system settings.';
    }
  } catch {
    return 'Notification permission could not be requested. Use this list to open tasks.';
  }

  return '';
};

const usePushSubscription = (enabled: boolean) => {
  useEffect(() => {
    if (!enabled || !pushSupport() || Notification.permission !== 'granted') return;

    void subscribePush().catch(() => {});
  }, [enabled]);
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
  if (pushSupport()) {
    await subscribePush().catch((error: unknown) =>
      toast.error("Couldn't sign this device up for notifications while Visor is closed", {
        detail: `They still show while it's open. ${errorText(error)}`,
      }),
    );
  }

  preferences.setState({ notifications: true });

  return true;
};

export const useNotificationPreference = () => {
  const enabled = useStore(preferences, (state) => state.notifications);
  const native = Boolean(useDesktopBridge()?.capabilities.notifications);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  usePushSubscription(enabled);

  const enable = async () => {
    setError('');
    setPending(true);

    return enablePreference(setError)
      .catch((error: unknown) => {
        toast.error("Couldn't turn on notifications", { error });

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
      } catch (error) {
        toast.error("Couldn't stop notifications on this device while Visor is closed", {
          error,
        });

        return;
      }
    }

    preferences.setState({ notifications: false });
  };

  return { enabled, error, toggle, enable, pending, native };
};

const api = hc<NoticesApp>('/api');

export const useClearNotices = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (ids: string[]) => call(api.notifications.clear.$post({ json: { ids } })),
    onSuccess: (clearedNotices) => {
      updateDashboard(client, (dashboard) => ({ ...dashboard, clearedNotices }));
    },
  });
};

export const useNotifications = (dashboard: Dashboard | undefined) => {
  const { enabled, error, toggle } = useNotificationPreference();

  return { notices: dashboard ? taskNotices(dashboard) : [], enabled, error, toggle };
};
