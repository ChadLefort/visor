import { afterEach, expect, test, vi } from 'bun:test';
import { runInNewContext } from 'node:vm';

import { webkitGtkPageScripts } from './webkitgtk';

afterEach(() => vi.useRealTimers());

const VIEW = 7;

const page = () => {
  const posted: unknown[] = [];

  const window: Record<string, unknown> = {
    __electrobunEventBridge: { postMessage: (message: string) => posted.push(JSON.parse(message)) },
    preloads: 0,
  };

  return {
    window,
    posted,
    run: (script: string) => runInNewContext(script, { window, setTimeout }),
  };
};

test('the host runs the page scripts once per page, sending through the native bridge', () => {
  vi.useFakeTimers();

  const f = page();
  const scripts = webkitGtkPageScripts(VIEW, 'window.preloads += 1;');

  f.run(scripts);
  f.run(scripts);
  expect(f.window.preloads).toBe(1);
  expect(f.window.__electrobunWebviewId).toBe(7);

  (f.window.__electrobunSendToHost as (message: unknown) => void)({ kind: 'restart' });
  expect(f.posted).toEqual([]);
  vi.runAllTimers();
  expect(f.posted).toEqual([
    {
      id: 'webviewEvent',
      type: 'message',
      payload: { id: 7, eventName: 'host-message', detail: JSON.stringify({ kind: 'restart' }) },
    },
  ]);
});

test("Electrobun's own helper wins where it ran, and a bad webview id never reaches a page", () => {
  const f = page();
  const own = () => {};

  f.window.__electrobunSendToHost = own;
  f.run(webkitGtkPageScripts(VIEW, 'window.preloads += 1;'));
  expect(f.window.__electrobunSendToHost).toBe(own);
  expect(f.window.preloads).toBe(1);

  for (const id of [0, -1, 1.5, Number.NaN]) {
    expect(() => webkitGtkPageScripts(id, '')).toThrow();
  }
});
