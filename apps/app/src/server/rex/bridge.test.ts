import { expect, test } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';

import { createRexBridge } from './bridge';
import { rexFixture } from './bridge.fixture';
import type { RexPart } from './stream';

test("lists each session's tabs and their panes with where they sit, leaving out other blocks", async () => {
  await using rex = await rexFixture();

  const { available, sessions } = await createRexBridge(rex.socket).sessions();

  expect(available).toBe(true);
  expect(sessions).toEqual([
    {
      id: rex.session,
      label: 'fixture',
      active: 'window:1',
      windows: [
        {
          id: 'window:1',
          label: 'code',
          focused: rex.block,
          zoomed: null,
          panes: [
            { id: rex.block, label: 'shell', rect: [0, 0, 0.7, 1], floating: false },
            { id: rex.beside, label: 'logs', rect: [0.7, 0, 0.3, 1], floating: false },
          ],
        },
        {
          id: 'window:2',
          label: '',
          focused: rex.tab,
          zoomed: null,
          panes: [{ id: rex.tab, label: 'shell', rect: [0, 0, 1, 1], floating: false }],
        },
      ],
    },
  ]);
});

test("gives the owner's keys behind the prefix, the config's last, and the popups they bind", async () => {
  await using rex = await rexFixture();

  const { keys, popups } = await createRexBridge(rex.socket).sessions();

  expect(keys['split-right']).toEqual(['ctrl+b', 'shift+5']);
  expect(keys.close).toEqual(['ctrl+b', 'x']);
  expect(keys['popup:lazygit']).toEqual(['cmd+g']);
  // Resize mode's = isn't a key the owner presses for balance outside that mode.
  expect(keys.balance).toBeUndefined();
  expect(popups).toEqual(['lazygit']);
});

test('says Rex is unavailable when nothing listens', async () => {
  const unavailable = { available: false, sessions: [], keys: {}, popups: [] };

  expect(await createRexBridge('/nonexistent/rex.sock').sessions()).toEqual(unavailable);
  expect(await createRexBridge(undefined).sessions()).toEqual(unavailable);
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

test("takes the terminal at the phone's size once, then only resizes it, while it's read", async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);
  const { promise: started, resolve } = Promise.withResolvers<void>();

  const stop = bridge.follow(rex.session, rex.block, { part: () => resolve(), ended: () => {} });

  await started;
  bridge.fit(rex.session, rex.block, { cols: 44, rows: 30 });
  bridge.fit(rex.session, rex.block, { cols: 44, rows: 18 });

  // The later size goes at once, and the take sends the latest when Rex answers it.
  await eventually(() => rex.called('com.superlogical.terminal.resize').length === 2);
  stop();
  // Nothing reads it now, so the Mac keeps it: the fit finds no stream and asks Rex nothing.
  bridge.fit(rex.session, rex.block, { cols: 80, rows: 24 });

  expect(rex.called('session.own_block')).toEqual([
    { session_id: rex.session, block_ids: [rex.block], mode: 'take' },
  ]);
  // A size that comes while it's being taken is the one it takes.
  expect(rex.called('com.superlogical.terminal.resize').map(({ args }) => args)).toEqual([
    { columns: 44, rows: 18 },
    { columns: 44, rows: 18 },
  ]);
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
