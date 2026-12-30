import { expect, it, mock } from 'bun:test';
import { runInNewContext } from 'node:vm';

import { serviceWorker } from './documents';

const origin = 'https://visor.example';

type WorkerEvent = {
  notification?: { data: { url: string }; tag?: string; close: () => void };
  data?: { json: () => unknown };
  waitUntil: (value: Promise<unknown>) => void;
};

type WindowClient = {
  url: string;
  postMessage: ReturnType<typeof mock>;
  focus: ReturnType<typeof mock>;
};

const notificationWorker = () => {
  const listeners = new Map<string, (event: WorkerEvent) => void>();
  let windows: WindowClient[] = [];
  const openWindow = mock(() => Promise.resolve());
  const reported: unknown[] = [];

  const showNotification = mock((_title: string, _options: NotificationOptions) =>
    Promise.resolve(),
  );

  runInNewContext(serviceWorker, {
    self: {
      location: { origin },
      registration: { showNotification },
      addEventListener: (name: string, callback: (event: WorkerEvent) => void) => {
        listeners.set(name, callback);
      },
      clients: { matchAll: async () => windows, openWindow },
    },
    URL,
    fetch: async (path: string, init: { body: string }) => {
      reported.push([path, JSON.parse(init.body)]);

      return new Response();
    },
  });

  const fire = async (name: string, event: Omit<WorkerEvent, 'waitUntil'>) => {
    const pending: Promise<unknown>[] = [];

    listeners.get(name)?.({ ...event, waitUntil: (value) => pending.push(value) });
    await Promise.all(pending);
  };

  const touch = (name: string) => (url: string, tag?: string) =>
    fire(name, { notification: { data: { url }, ...(tag ? { tag } : {}), close: () => {} } });

  const dispatch = touch('notificationclick');
  const dismiss = touch('notificationclose');
  const push = (notice: object) => fire('push', { data: { json: () => notice } });

  const setWindows = (next: WindowClient[]) => {
    windows = next;
  };

  return { dispatch, dismiss, push, openWindow, setWindows, reported, showNotification };
};

it('tells the server a notification was opened or dismissed, so it clears on the owner’s other devices', async () => {
  const { dispatch, dismiss, reported } = notificationWorker();

  await dispatch('/chat/chat-1', 'chat-1');
  await dismiss('/calendar', 'event-1');
  await dispatch('/chat/chat-2');

  expect(reported).toEqual([
    ['/api/push/dismissed', { ids: ['chat-1'] }],
    ['/api/push/dismissed', { ids: ['event-1'] }],
  ]);
});

it('opens a notification ticket in an existing app window and rejects external targets', async () => {
  const { dispatch, openWindow, setWindows } = notificationWorker();

  await dispatch('/work/PROJ-123');
  expect(openWindow).toHaveBeenCalledWith(`${origin}/work/PROJ-123`);

  const client = {
    url: `${origin}/work/PROJ-9`,
    postMessage: mock(() => {}),
    focus: mock(() => Promise.resolve()),
  };

  setWindows([client]);
  await dispatch('/work/PROJ-123');
  expect(client.postMessage).toHaveBeenCalledWith({
    type: 'visor-open-ticket',
    ticket: 'PROJ-123',
  });
  expect(client.focus).toHaveBeenCalledTimes(1);

  await dispatch('/chat/chat-1');
  expect(client.postMessage).toHaveBeenLastCalledWith({
    type: 'visor-open-ticket',
    ticket: 'chat-1',
  });

  for (const url of [
    'http://foreign.example/work/PROJ-123',
    'https://foreign.example/api/tickets',
    '/api/tickets/PROJ-123/stop',
    'http://[',
    '/auth/callback',
  ]) {
    await dispatch(url);
  }

  expect(openWindow).toHaveBeenCalledTimes(1);
  expect(client.postMessage).toHaveBeenCalledTimes(2);
});

it('opens any other page a notice points to through the app, or a new window', async () => {
  const { dispatch, openWindow, setWindows } = notificationWorker();
  const event = '/calendar?date=2026-11-07&home=calendar.work%7Cstandup%7C1';

  await dispatch(event);
  expect(openWindow).toHaveBeenCalledWith(`${origin}${event}`);

  const app = {
    url: `${origin}/work/PROJ-9`,
    postMessage: mock(() => {}),
    focus: mock(() => Promise.resolve()),
  };

  setWindows([app]);

  for (const path of [
    '/todos?todo=todo-1',
    '/bot/crons?q=Nightly%20digest',
    '/settings/instances',
  ]) {
    await dispatch(path);
  }

  expect(app.postMessage.mock.calls).toEqual([
    [{ type: 'visor-open-page', path: '/todos?todo=todo-1' }],
    [{ type: 'visor-open-page', path: '/bot/crons?q=Nightly%20digest' }],
    [{ type: 'visor-open-page', path: '/settings/instances' }],
  ] as never);
});

it("opens another instance's page inside the app, which opens first if it isn't already", async () => {
  const { dispatch, openWindow, setWindows } = notificationWorker();
  const mac = 'https://pi-mac.example.com/work/PROJ-7';

  await dispatch('/chat/chat-1');
  await dispatch(mac);

  expect(openWindow.mock.calls).toEqual([
    [`${origin}/chat/chat-1`],
    [`/?instance=${encodeURIComponent(mac)}`],
  ] as never);

  const app = {
    url: `${origin}/work/PROJ-9`,
    postMessage: mock(() => {}),
    focus: mock(() => Promise.resolve()),
  };

  setWindows([app]);
  await dispatch(mac);
  expect(app.postMessage).toHaveBeenCalledWith({ type: 'visor-open-instance', url: mac });
  expect(app.focus).toHaveBeenCalledTimes(1);
});

it('shows each push as a notification that links where the notice points', async () => {
  const { push, showNotification } = notificationWorker();

  await push({
    title: 'PROJ-1 · Blocked',
    body: 'Which branch?',
    url: '/work/PROJ-1',
    tag: 'PROJ-1:blocked',
  });

  expect(showNotification).toHaveBeenCalledWith('PROJ-1 · Blocked', {
    body: 'Which branch?',
    tag: 'PROJ-1:blocked',
    icon: '/pwa/notification-icon.png',
    data: { url: '/work/PROJ-1' },
  });
});
