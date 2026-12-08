import { expect, it, mock } from 'bun:test';
import { runInNewContext } from 'node:vm';

import { serviceWorker } from './documents';

const origin = 'https://visor.example';

type NotificationClick = {
  notification: { data: { url: string }; tag?: string; close: () => void };
  waitUntil: (value: Promise<unknown>) => void;
};

type WindowClient = {
  url: string;
  postMessage: ReturnType<typeof mock>;
  focus: ReturnType<typeof mock>;
};

const notificationWorker = () => {
  const listeners = new Map<string, (event: NotificationClick) => void>();
  let windows: WindowClient[] = [];
  const openWindow = mock(() => Promise.resolve());
  const reported: unknown[] = [];

  runInNewContext(serviceWorker, {
    self: {
      location: { origin },
      addEventListener: (name: string, callback: (event: NotificationClick) => void) => {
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

  const fire = async (name: string, url: string, tag?: string) => {
    const pending: Promise<unknown>[] = [];

    listeners.get(name)?.({
      notification: { data: { url }, ...(tag ? { tag } : {}), close: () => {} },
      waitUntil: (value) => pending.push(value),
    });
    await Promise.all(pending);
  };

  const dispatch = (url: string, tag?: string) => fire('notificationclick', url, tag);

  const setWindows = (next: WindowClient[]) => {
    windows = next;
  };

  return { dispatch, fire, openWindow, setWindows, reported };
};

it('tells the server a notification was opened or dismissed, so it clears on the owner’s other devices', async () => {
  const { dispatch, fire, reported } = notificationWorker();

  await dispatch('/chat/chat-1', 'chat-1');
  await fire('notificationclose', '/calendar', 'event-1');
  await dispatch('/chat/chat-2');

  expect(reported).toEqual([
    ['/api/push/dismissed', { ids: ['chat-1'] }],
    ['/api/push/dismissed', { ids: ['event-1'] }],
  ]);
});

it('opens a notification ticket in an existing app window and rejects external targets', async () => {
  const { dispatch, openWindow, setWindows } = notificationWorker();

  await dispatch('/development/PROJ-123');
  expect(openWindow).toHaveBeenCalledWith(`${origin}/development/PROJ-123`);

  const client = {
    url: `${origin}/development/PROJ-9`,
    postMessage: mock(() => {}),
    focus: mock(() => Promise.resolve()),
  };

  setWindows([client]);
  await dispatch('/development/PROJ-123');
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
    'http://foreign.example/development/PROJ-123',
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
    url: `${origin}/development/PROJ-9`,
    postMessage: mock(() => {}),
    focus: mock(() => Promise.resolve()),
  };

  setWindows([app]);

  for (const path of ['/todos?todo=todo-1', '/bot?q=Nightly%20digest', '/settings/instances']) {
    await dispatch(path);
  }

  expect(app.postMessage.mock.calls).toEqual([
    [{ type: 'visor-open-page', path: '/todos?todo=todo-1' }],
    [{ type: 'visor-open-page', path: '/bot?q=Nightly%20digest' }],
    [{ type: 'visor-open-page', path: '/settings/instances' }],
  ] as never);
});

it("opens another instance's page inside the app, which opens first if it isn't already", async () => {
  const { dispatch, openWindow, setWindows } = notificationWorker();
  const mac = 'https://pi-mac.example.com/development/PROJ-7';

  await dispatch('/chat/chat-1');
  await dispatch(mac);

  expect(openWindow.mock.calls).toEqual([
    [`${origin}/chat/chat-1`],
    [`/?instance=${encodeURIComponent(mac)}`],
  ] as never);

  const app = {
    url: `${origin}/development/PROJ-9`,
    postMessage: mock(() => {}),
    focus: mock(() => Promise.resolve()),
  };

  setWindows([app]);
  await dispatch(mac);
  expect(app.postMessage).toHaveBeenCalledWith({ type: 'visor-open-instance', url: mac });
  expect(app.focus).toHaveBeenCalledTimes(1);
});

it('shows each push as a notification that links where the notice points', async () => {
  let push: ((event: unknown) => void) | undefined;

  const showNotification = mock((_title: string, _options: NotificationOptions) =>
    Promise.resolve(),
  );

  runInNewContext(serviceWorker, {
    self: {
      location: { origin },
      registration: { showNotification },
      addEventListener: (name: string, callback: (event: unknown) => void) => {
        if (name === 'push') push = callback;
      },
    },
    URL,
  });

  let pending: Promise<void> | undefined;

  push?.({
    data: {
      json: () => ({
        title: 'PROJ-1 · Blocked',
        body: 'Which branch?',
        url: '/development/PROJ-1',
        tag: 'PROJ-1:blocked',
      }),
    },
    waitUntil: (value: Promise<void>) => {
      pending = value;
    },
  });
  await pending;

  expect(showNotification).toHaveBeenCalledWith('PROJ-1 · Blocked', {
    body: 'Which branch?',
    tag: 'PROJ-1:blocked',
    icon: '/pwa/notification-icon.png',
    data: { url: '/development/PROJ-1' },
  });
});

it('opens a project URL as a page, not as a ticket', async () => {
  const { dispatch, setWindows } = notificationWorker();

  const app = {
    url: `${origin}/development/PROJ-9`,
    postMessage: mock(() => {}),
    focus: mock(() => Promise.resolve()),
  };

  setWindows([app]);
  await dispatch('/projects/chat-1');
  expect(app.postMessage).toHaveBeenCalledWith({
    type: 'visor-open-page',
    path: '/projects/chat-1',
  });
});
