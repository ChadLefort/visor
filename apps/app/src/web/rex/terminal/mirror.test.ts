/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { gzipSync } from 'node:zlib';

import { waitFor } from '@testing-library/react';
import { REX_EVENTS } from '@visor/shared/rex/rex';

import { ghostty, lastTerminal } from '~/web/terminal/ghostty.fixture';

import type { rexRoutes } from '../api';
import { createMirror } from './mirror';

const base64 = (bytes: string | Uint8Array) => Buffer.from(bytes).toString('base64');

class FakeStream extends EventTarget {
  static latest: FakeStream | undefined;

  constructor() {
    super();
    FakeStream.latest = this;
  }

  close = () => {};
  send = (name: string, data: string) => this.dispatchEvent(new MessageEvent(name, { data }));
}

const saved: unknown = Reflect.get(globalThis, 'EventSource');

beforeEach(() => {
  Reflect.set(globalThis, 'EventSource', FakeStream);
});

afterEach(() => {
  Reflect.set(globalThis, 'EventSource', saved);
});

const mirrored = () => {
  const typed: string[] = [];
  const asked: unknown[] = [];
  let live = 0;

  // oxlint-disable-next-line visor/comments -- the two calls a mirror makes, without the server they are typed by
  const pane = {
    events: '/api/rex/events',
    input: async (data: string) => {
      typed.push(data);

      return Response.json({ ok: true });
    },
    fit: async (size: unknown) => {
      asked.push(size);

      return Response.json({ ok: true });
    },
  } as unknown as ReturnType<typeof rexRoutes>;

  const mirror = createMirror(ghostty, document.createElement('div'), pane, {
    live: () => {
      live += 1;
    },
    dropped: () => {},
    failed: (error) => {
      throw error;
    },
    takeFocus: () => false,
  });

  return { mirror, typed, asked, live: () => live };
};

test('output that comes while the picture is unzipped lands on top of it, and only typing is sent', async () => {
  const { mirror, typed, asked } = mirrored();
  const close = mirror.connect(false);
  const stream = FakeStream.latest;

  stream?.send(REX_EVENTS.snapshot, base64(gzipSync('')));
  stream?.send(REX_EVENTS.data, base64('what are you? \u001b[c'));
  stream?.send(REX_EVENTS.resize, JSON.stringify({ cols: 90, rows: 30 }));

  await waitFor(() => expect(lastTerminal()?.sizes).toEqual([[90, 30]]));
  expect(lastTerminal()?.written).toEqual(['what are you? \u001b[c']);
  expect(asked).toEqual([{ cols: 90, rows: 30 }]);

  lastTerminal()?.type('ls');
  await waitFor(() => expect(typed).toEqual(['ls']));

  close();
  mirror.release();
  expect(lastTerminal()?.disposed).toBe(true);
});

test('under a chat it only says the terminal is there, and leaves the picture alone', async () => {
  const { mirror, live } = mirrored();
  const before = lastTerminal();
  const close = mirror.connect(true);

  FakeStream.latest?.send(REX_EVENTS.snapshot, base64(gzipSync('')));
  expect(live()).toBe(1);
  expect(lastTerminal()).toBe(before);
  close();
  mirror.release();
});
