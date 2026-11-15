import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { fakeDesktopBridge } from '@/desktop/bridge.fixture';
import { dashboard as empty } from '@/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { preferences } from '@/web/preferences/store';

import { useNotifications } from './useNotifications';

// The Mac app's bridge, in front, recording what it's asked to show.
const shown: unknown[] = [];

document.hasFocus = () => true;
preferences.setState({ notifications: true });
Object.assign(window, {
  visorDesktop: fakeDesktopBridge({
    capabilities: { notifications: true, windowLook: false, frame: false },
    notify: (notification) => shown.push(notification) > 0,
    requestNotificationPermission: async () => 'granted',
  }),
});

const loaded = Date.now();
const minutesFromNow = (minutes: number) => new Date(loaded + minutes * 60_000).toISOString();

// A Home Assistant meeting ten minutes out and a to-do due a minute ago.
const planned = (switches: Dashboard['reminderNotices']): Dashboard => ({
  ...empty,
  upcoming: {
    events: [],
    home: [
      {
        id: 'calendar.work|standup|1',
        calendar: { id: 'calendar.work', name: 'Work' },
        title: 'Standup',
        time: { kind: 'timed', start: minutesFromNow(10), end: minutesFromNow(25) },
      },
    ],
    reminder: '15m',
  },
  todos: [
    {
      id: 'todo-12345678-1234-4234-8234-123456789abc',
      revision: 0,
      title: 'Water the plants',
      notes: '',
      dueAt: minutesFromNow(-1),
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  reminderNotices: switches,
});

// Opening a notice goes nowhere here.
const stay = () => {};

const Notices = ({ dashboard }: { dashboard: Dashboard }) => {
  useNotifications(dashboard, stay);

  return null;
};

const Fixture = () => {
  const [dashboard, setDashboard] = useState<Dashboard>(empty);

  useEffect(() => {
    Object.assign(window, {
      fixture: {
        shown,
        plan: (switches: Dashboard['reminderNotices']) => setDashboard(planned(switches)),
        clear: () => setDashboard(empty),
      },
    });
  }, []);

  return <Notices dashboard={dashboard} />;
};

const element = document.getElementById('root');

if (element)
  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={new QueryClient()}>
        <Fixture />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
