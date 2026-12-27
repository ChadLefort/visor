import { afterEach, expect, test, vi } from 'bun:test';
import { runInNewContext } from 'node:vm';

import * as z from 'zod';

import { webkitGtkPageScripts } from './webkitgtk';

afterEach(() => vi.useRealTimers());

const IDS = { window: 3, view: 7 };

type Pointer = { target: 'bar' | 'button'; button: number; x: number; y: number };

const page = () => {
  const posted: unknown[] = [];
  const moves: unknown[] = [];
  const listeners = new Map<string, (event: Pointer) => void>();

  const window: Record<string, unknown> = {
    __electrobunEventBridge: { postMessage: (message: string) => posted.push(JSON.parse(message)) },
    __electrobunInternalBridge: {
      postMessage: (batch: string) =>
        moves.push(
          ...z
            .array(z.string())
            .parse(JSON.parse(batch))
            .map((move) => JSON.parse(move)),
        ),
    },
    addEventListener: (type: string, listener: (event: Pointer) => void) =>
      listeners.set(type, listener),
    preloads: 0,
  };

  const getComputedStyle = (target: Pointer['target']) => ({
    getPropertyValue: () => (target === 'bar' ? ' drag' : ' no-drag'),
  });

  return {
    window,
    posted,
    moves,
    run: (script: string) => runInNewContext(script, { window, setTimeout, getComputedStyle }),
    point: (type: string, event: Partial<Pointer> = {}) =>
      listeners.get(type)?.({ target: 'bar', button: 0, x: 100, y: 20, ...event }),
  };
};

test('the host runs the page scripts once per page, sending through the native bridge', () => {
  vi.useFakeTimers();

  const f = page();
  const scripts = webkitGtkPageScripts(IDS, 'window.preloads += 1;');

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
  f.run(webkitGtkPageScripts(IDS, 'window.preloads += 1;'));
  expect(f.window.__electrobunSendToHost).toBe(own);
  expect(f.window.preloads).toBe(1);

  for (const id of [0, -1, 1.5, Number.NaN]) {
    expect(() => webkitGtkPageScripts({ ...IDS, view: id }, '')).toThrow();
    expect(() => webkitGtkPageScripts({ ...IDS, window: id }, '')).toThrow();
  }
});

test('dragging a row that moves the window hands the pointer over once, and a click never does', () => {
  const f = page();

  f.run(webkitGtkPageScripts(IDS, ''));

  f.point('mousedown');
  f.point('mousemove', { x: 102 });
  f.point('mouseup', { x: 102 });
  f.point('mousemove', { x: 300 });
  expect(f.moves).toEqual([]);

  for (const press of [{ target: 'button' }, { button: 2 }] as const) {
    f.point('mousedown', press);
    f.point('mousemove', { x: 300 });
    f.point('mouseup');
  }

  expect(f.moves).toEqual([]);

  f.point('mousedown');
  f.point('mousemove', { x: 110 });
  f.point('mousemove', { x: 200 });
  expect(f.moves).toEqual([
    { type: 'message', id: 'startWindowMove', payload: { id: IDS.window } },
  ]);
});
