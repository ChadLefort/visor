/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, setSystemTime, spyOn, test, vi } from 'bun:test';

import { act, renderHook } from '@testing-library/react';
import { SSE_EVENTS, SSE_STALE_MS } from '@visor/shared/streams/transport';
import { restoreAfterTest } from '@visor/testing/render.fixture';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import type { DesktopNotification } from '~/desktop/interactions';
import { preferences } from '~/web/preferences/store';

import { useNoticeStream } from './useNoticeStream';

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readyState = 1;
  readonly listeners = new Map<string, (event: MessageEvent<unknown>) => void>();

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(name: string, listener: (event: MessageEvent<unknown>) => void) {
    this.listeners.set(name, listener);
  }

  removeEventListener(name: string) {
    this.listeners.delete(name);
  }

  emit(name: string, data?: unknown) {
    this.listeners.get(name)?.(new MessageEvent(name, { data: JSON.stringify(data) }));
  }

  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
}

const reply = { title: 'Morning briefing', body: 'Replied', path: '/chat/chat-1', tag: 'chat-1' };
const tower = { url: 'https://visor-tower.example.com', name: 'Tower' };

const latest = () => FakeEventSource.instances.at(-1);

const listen = async () => {
  const hook = renderHook(() => useNoticeStream(() => {}));

  await act(async () => {});

  return hook;
};

beforeEach(() => {
  FakeEventSource.instances = [];
  Reflect.set(globalThis, 'EventSource', FakeEventSource);
  preferences.setState({ notifications: true });
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'visorDesktop');
  Reflect.deleteProperty(globalThis, 'EventSource');
  Reflect.deleteProperty(globalThis, 'Notification');
});

const showsInBackground = (show: (title: string) => { close: () => void }) => {
  Reflect.set(
    globalThis,
    'Notification',
    class {
      static permission = 'granted';
      readonly close: () => void;

      constructor(title: string) {
        this.close = show(title).close;
      }
    },
  );
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

  const focus = spyOn(document, 'hasFocus').mockReturnValue(false);

  restoreAfterTest(() => focus.mockRestore());

  return focus;
};

const desktopApp = () => {
  const shown: DesktopNotification[] = [];

  window.visorDesktop = fakeDesktopBridge({
    capabilities: { notifications: true },
    notify: (notification) => {
      shown.push(notification);

      return true;
    },
  });

  return shown;
};

test('the desktop app shows each notice, naming a linked instance', async () => {
  const shown = desktopApp();

  await listen();

  expect(latest()?.url).toBe('/api/push/notices?desktop=1');

  latest()?.emit('notice', reply);
  latest()?.emit('notice', { ...reply, instance: tower });
  latest()?.emit('notice', { ...reply, path: 'https://evil.invalid' });

  expect(shown).toEqual([
    { title: 'Morning briefing', body: 'Replied' },
    { title: 'Tower · Morning briefing', body: 'Replied' },
  ]);
});

test('takes away each notice the server withdraws', async () => {
  const closed: string[] = [];

  showsInBackground((title) => ({ close: () => closed.push(title) }));
  await listen();
  latest()?.emit('notice', reply);
  latest()?.emit('notice', { ...reply, title: 'Evening briefing', tag: 'chat-2' });
  await act(async () => {});

  latest()?.emit('withdraw', { ids: ['chat-1', 'chat-9'] });
  latest()?.emit('withdraw', 'garbled');

  expect(closed).toEqual(['Morning briefing']);
});

test('listens again after the stream gives up, as while the backend restarts', async () => {
  desktopApp();
  await listen();

  const first = latest();

  vi.useFakeTimers();
  first?.close();
  first?.emit('error');
  expect(FakeEventSource.instances).toHaveLength(1);

  vi.advanceTimersByTime(5000);

  expect(FakeEventSource.instances).toHaveLength(2);
});

test('listens again when the stream went silent while the computer slept', async () => {
  const shown = desktopApp();

  await listen();
  latest()?.emit(SSE_EVENTS.ping);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(FakeEventSource.instances).toHaveLength(1);

  setSystemTime(new Date(Date.now() + SSE_STALE_MS + 1000));

  try {
    document.dispatchEvent(new Event('visibilitychange'));
  } finally {
    setSystemTime();
  }

  expect(FakeEventSource.instances).toHaveLength(2);

  latest()?.emit('notice', reply);
  expect(shown.map(({ title }) => title)).toEqual(['Morning briefing']);
});

test('listens nowhere until the bell is on', async () => {
  preferences.setState({ notifications: false });
  desktopApp();
  await listen();

  expect(FakeEventSource.instances).toEqual([]);
});

test('a browser without Web Push shows its own notices only while in the background', async () => {
  const shown: string[] = [];

  const focus = showsInBackground((title) => {
    shown.push(title);

    return { close: () => {} };
  });

  focus.mockReturnValue(true);

  await listen();

  expect(latest()?.url).toBe('/api/push/notices');

  latest()?.emit('notice', { ...reply, title: 'In front' });
  focus.mockReturnValue(false);
  latest()?.emit('notice', { ...reply, title: 'Behind' });
  latest()?.emit('notice', { ...reply, title: 'Linked', instance: tower });
  await act(async () => {});

  expect(shown).toEqual(['Behind']);
});
