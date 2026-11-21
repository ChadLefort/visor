import { expect, test } from 'bun:test';

import { createRexBridge } from './bridge';
import { rexFixture } from './bridge.fixture';
import type { RexPart } from './stream';

test('lists the terminals in each session, leaving out other blocks', async () => {
  await using rex = await rexFixture();

  expect(await createRexBridge(rex.socket).sessions()).toEqual({
    available: true,
    sessions: [
      {
        id: rex.session,
        label: 'fixture',
        terminals: [{ id: rex.block, label: 'shell', placed: true }],
      },
    ],
  });
});

test('says Rex is unavailable when nothing listens', async () => {
  expect(await createRexBridge('/nonexistent/rex.sock').sessions()).toEqual({
    available: false,
    sessions: [],
  });
  expect(await createRexBridge(undefined).sessions()).toEqual({ available: false, sessions: [] });
});

test("follows a terminal: its snapshot, its size, then the program's output", async () => {
  await using rex = await rexFixture();
  const parts: RexPart[] = [];
  const { promise: three, resolve } = Promise.withResolvers<void>();

  const stop = createRexBridge(rex.socket).follow(rex.session, rex.block, {
    part: (part) => {
      parts.push(part);

      if (parts.length === 3) resolve();
    },
    ended: () => {},
  });

  await three;
  stop();

  expect(parts.map((part) => part.type)).toEqual(['snapshot', 'resize', 'data']);
  expect(parts[1]).toEqual({ type: 'resize', cols: 40, rows: 12 });
  expect(new TextDecoder().decode((parts[2] as { bytes: Uint8Array }).bytes)).toBe('hello');
});

test('a stream that cannot start ends', async () => {
  const { promise: ended, resolve } = Promise.withResolvers<void>();

  createRexBridge('/nonexistent/rex.sock').follow('session:x', 'block:y', {
    part: () => {},
    ended: resolve,
  });

  await ended;
});

test('types into a terminal', async () => {
  await using rex = await rexFixture();

  await createRexBridge(rex.socket).write(rex.session, rex.block, 'ls\r');

  expect(rex.written).toEqual(['ls\r']);
});
