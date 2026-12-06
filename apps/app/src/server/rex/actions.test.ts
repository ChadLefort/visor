import { expect, test } from 'bun:test';

import { createRexBridge } from './bridge';
import { rexFixture } from './bridge.fixture';

test('splits the phone’s pane where it works, and shows the new one', async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);

  expect(await bridge.act(rex.session, { action: 'split-right', block: rex.block })).toEqual({
    focus: { session: rex.session, block: rex.created },
  });
  await bridge.act(rex.session, { action: 'split-down', block: rex.block });

  expect(rex.called('session.new_split')).toEqual([
    expect.objectContaining({
      anchor_id: rex.block,
      direction: 'horizontal',
      side: 'after',
      focus: true,
      layout: {
        block: { flavor: 'com.superlogical.terminal.shell', options: { cwd: '/work/visor' } },
      },
    }),
    expect.objectContaining({ direction: 'vertical' }),
  ]);
});

test('closes a pane and shows what Rex focuses next; zooms the one shown', async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);

  expect(await bridge.act(rex.session, { action: 'close', block: rex.beside })).toEqual({
    focus: { session: rex.session, block: rex.block },
  });
  await bridge.act(rex.session, { action: 'zoom', block: rex.beside });

  expect(rex.called('block.close')).toEqual([{ session_id: rex.session, block_id: rex.beside }]);
  expect(rex.called('session.zoom_block')).toEqual([
    { session_id: rex.session, block_id: rex.beside },
  ]);
});

test('balance evens out the window’s splits', async () => {
  await using rex = await rexFixture();

  await createRexBridge(rex.socket).act(rex.session, { action: 'balance', block: rex.block });

  expect(rex.called('session.resize_pane')).toEqual([
    {
      session_id: rex.session,
      direction: 'horizontal',
      before_block_id: rex.block,
      after_block_id: rex.beside,
      ratio: 0.5,
    },
    {
      session_id: rex.session,
      direction: 'vertical',
      before_block_id: rex.beside,
      after_block_id: rex.notes,
      ratio: 0.5,
    },
  ]);
});

test('moves to the next pane from the one the phone shows', async () => {
  await using rex = await rexFixture();

  await createRexBridge(rex.socket).act(rex.session, { action: 'next-pane', block: rex.beside });

  const methods = rex.calls.map((call) => call.method);

  // Rex moves on from its own focus, so the phone's pane has to take it first.
  expect(methods.indexOf('session.focus_block')).toBeLessThan(
    methods.indexOf('session.focus_next_pane'),
  );
  expect(rex.called('session.focus_block')).toEqual([
    { session_id: rex.session, block_id: rex.beside },
  ]);
});

test('goes to a tab by number and opens a new one beside the pane', async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);

  await bridge.act(rex.session, { action: 'go-to-tab', index: 2 });

  expect(rex.called('session.focus_window')).toEqual([
    { session_id: rex.session, window_id: 'window:2' },
  ]);
  expect(await bridge.act(rex.session, { action: 'new-tab', block: rex.block })).toEqual({
    focus: { session: rex.session, block: rex.created },
  });
});

test("runs the owner's config actions, and follows a new session to it", async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);

  const created = await bridge.act(rex.session, { action: 'new-session' });

  expect(created.focus?.session).toBe(rex.otherSession);

  await bridge.act(rex.session, { action: 'popup', name: 'lazygit', block: rex.block });

  expect(rex.called('client.action')).toEqual([
    { action: 'session_new_numbered', session_id: rex.session },
    { action: 'popup', session_id: rex.session, block_id: rex.block, args: { name: 'lazygit' } },
  ]);
});

test('starts a session with one window holding a shell, and shows it', async () => {
  await using rex = await rexFixture();

  expect(await createRexBridge(rex.socket).create()).toEqual({
    focus: { session: rex.newSession, block: rex.created },
  });
  expect(rex.called('session.create')).toEqual([
    { initial_windows: [{ layout: { block: { flavor: 'com.superlogical.terminal.shell' } } }] },
  ]);
});

test('opens a window in a session from the list, where no pane says where to start', async () => {
  await using rex = await rexFixture();

  expect(await createRexBridge(rex.socket).act(rex.session, { action: 'new-tab' })).toEqual({
    focus: { session: rex.session, block: rex.created },
  });
  expect(rex.called('session.new_window')).toEqual([
    {
      session_id: rex.session,
      layout: { block: { flavor: 'com.superlogical.terminal.shell' } },
      focus: true,
    },
  ]);
});

test('shows what Rex focused when its answer leaves out the new panes', async () => {
  await using rex = await rexFixture({ sparse: true });
  const bridge = createRexBridge(rex.socket);

  expect(await bridge.create()).toEqual({ focus: { session: rex.newSession, block: rex.created } });
  expect(await bridge.act(rex.session, { action: 'new-tab' })).toEqual({
    focus: { session: rex.session, block: rex.block },
  });
  expect(await bridge.act(rex.session, { action: 'split-right', block: rex.block })).toEqual({
    focus: { session: rex.session, block: rex.block },
  });
});

test('renames and closes a window by its id, and shows what Rex focuses after', async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);

  await bridge.act(rex.session, { action: 'rename-window', window: 'window:2', label: 'build' });

  expect(await bridge.act(rex.session, { action: 'close-window', window: 'window:2' })).toEqual({
    focus: { session: rex.session, block: rex.block },
  });
  expect(rex.called('session.set_window_label')).toEqual([
    { session_id: rex.session, window_id: 'window:2', label: 'build' },
  ]);
  expect(rex.called('session.close_window')).toEqual([
    { session_id: rex.session, window_id: 'window:2' },
  ]);
});

test("moves a session before another in Rex's order, or to the end when none is named", async () => {
  await using rex = await rexFixture({ twoSessions: true });
  const bridge = createRexBridge(rex.socket);
  const order = async () => (await bridge.sessions()).sessions.map((session) => session.id);

  await bridge.act(rex.newSession, { action: 'move-session', before: rex.session });
  expect(await order()).toEqual([rex.newSession, rex.session]);

  await bridge.act(rex.newSession, { action: 'move-session' });
  expect(await order()).toEqual([rex.session, rex.newSession]);
});

test("moves a window before another in its session, or to the end, and fails on one Rex doesn't have", async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);

  const order = async () =>
    (await bridge.sessions()).sessions[0]?.windows.map((window) => window.id);

  await bridge.act(rex.session, { action: 'move-window', window: 'window:2', before: 'window:1' });
  expect(await order()).toEqual(['window:2', 'window:1']);

  await bridge.act(rex.session, { action: 'move-window', window: 'window:2' });
  expect(await order()).toEqual(['window:1', 'window:2']);

  await expect(
    bridge.act(rex.session, { action: 'move-window', window: 'window:9', before: 'window:1' }),
  ).rejects.toThrow();
  expect(await order()).toEqual(['window:1', 'window:2']);
});

test('renames a pane by its block, and shows what Rex focuses after', async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);

  expect(
    await bridge.act(rex.session, { action: 'rename-block', block: rex.beside, label: 'logs' }),
  ).toEqual({ focus: { session: rex.session, block: rex.block } });
  expect(rex.called('session.set_block_label')).toEqual([
    { session_id: rex.session, block_id: rex.beside, label: 'logs' },
  ]);
});

test('renames a session, and closes it on a connection attached to it, leaving nothing to show', async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);

  await bridge.act(rex.session, { action: 'rename-session', label: 'work' });

  expect(await bridge.act(rex.session, { action: 'close-session' })).toEqual({ focus: null });
  expect(rex.called('session.set_label')).toEqual([{ session_id: rex.session, label: 'work' }]);

  const methods = rex.calls.map((call) => call.method);

  // Rex refuses to destroy a session the connection isn't attached to.
  expect(methods.lastIndexOf('session.attach')).toBeLessThan(methods.indexOf('session.destroy'));
  expect(rex.called('session.destroy')).toEqual([{ session_id: rex.session }]);
});

test('moves a pane into a split on the side of the pane it was dropped on', async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);

  expect(
    await bridge.act(rex.session, {
      action: 'move-pane',
      block: rex.tab,
      target: rex.block,
      side: 'top',
    }),
  ).toEqual({ focus: { session: rex.session, block: rex.tab } });
  await bridge.act(rex.session, {
    action: 'move-pane',
    block: rex.tab,
    target: rex.block,
    side: 'right',
  });

  expect(rex.called('session.move_block')).toEqual([
    {
      session_id: rex.session,
      block_id: rex.tab,
      anchor_block_id: rex.block,
      direction: 'vertical',
      side: 'before',
    },
    expect.objectContaining({ direction: 'horizontal', side: 'after' }),
  ]);
});

test('breaks a pane out to its own tab through a stand-in shell that then closes', async () => {
  await using rex = await rexFixture();

  expect(
    await createRexBridge(rex.socket).act(rex.session, { action: 'break-out', block: rex.beside }),
  ).toEqual({ focus: { session: rex.session, block: rex.beside } });
  expect(rex.called('session.new_window')).toEqual([expect.objectContaining({ focus: false })]);
  expect(rex.called('session.move_block')).toEqual([
    { session_id: rex.session, block_id: rex.beside, anchor_block_id: rex.created },
  ]);
  expect(rex.called('block.close')).toEqual([{ session_id: rex.session, block_id: rex.created }]);
});

test('leaves a pane that is already alone in its tab where it is', async () => {
  await using rex = await rexFixture();

  await createRexBridge(rex.socket).act(rex.session, { action: 'break-out', block: rex.tab });

  expect(rex.called('session.new_window')).toEqual([]);
});

test('puts the pane back and closes the new tab when the stand-in shell won’t close', async () => {
  await using rex = await rexFixture({ failing: 'block.close' });

  await expect(
    createRexBridge(rex.socket).act(rex.session, { action: 'break-out', block: rex.beside }),
  ).rejects.toThrow('fixture failure');

  expect(rex.called('session.move_block')).toEqual([
    expect.objectContaining({ block_id: rex.beside, anchor_block_id: rex.created }),
    {
      session_id: rex.session,
      block_id: rex.beside,
      anchor_block_id: rex.notes,
      direction: 'vertical',
      side: 'before',
      ratio: 0.5,
    },
  ]);
  expect(rex.called('session.close_window')).toEqual([
    { session_id: rex.session, window_id: 'window:3' },
  ]);
});

test('closes the new tab when the pane can’t move into it', async () => {
  await using rex = await rexFixture({ failing: 'session.move_block' });

  await expect(
    createRexBridge(rex.socket).act(rex.session, { action: 'break-out', block: rex.beside }),
  ).rejects.toThrow('fixture failure');

  expect(rex.called('session.close_window')).toEqual([
    { session_id: rex.session, window_id: 'window:3' },
  ]);
  expect(rex.called('block.close')).toEqual([]);
});
