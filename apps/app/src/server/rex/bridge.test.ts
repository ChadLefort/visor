import { expect, test } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';

import { createRexBridge } from './bridge';
import { rexFixture } from './bridge.fixture';
import type { RexPart } from './stream';

test("lists each session's tabs with Rex's splits and their panes, leaving out other blocks", async () => {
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
          layout: {
            split: {
              direction: 'horizontal',
              ratio: 0.7,
              before: { pane: rex.block },
              after: {
                split: {
                  direction: 'vertical',
                  ratio: 0.5,
                  before: { pane: rex.beside },
                  after: { pane: rex.notes },
                },
              },
            },
          },
          panes: [
            {
              id: rex.block,
              paneKey: `rex:${rex.session}:${rex.block}`,
              label: 'visor',
              program: 'zsh',
              folder: '/work/visor',
              chatHarness: null,
              status: 'working',
              rect: [0, 0, 0.7, 1],
              floating: false,
            },
            {
              id: rex.beside,
              paneKey: `rex:${rex.session}:${rex.beside}`,
              label: 'logs',
              program: 'zsh',
              folder: '/work/visor',
              chatHarness: null,
              status: 'blocked',
              rect: [0.7, 0, 0.3, 0.5],
              floating: false,
            },
          ],
        },
        {
          id: 'window:2',
          label: '',
          focused: rex.tab,
          zoomed: null,
          layout: { pane: rex.tab },
          panes: [
            {
              id: rex.tab,
              paneKey: `rex:${rex.session}:${rex.tab}`,
              label: 'gemini · visor',
              program: 'gemini',
              folder: '/work/visor',
              chatHarness: null,
              status: 'idle',
              rect: [0, 0, 1, 1],
              floating: false,
            },
          ],
        },
      ],
    },
  ]);
});

test('reads every session without joining one, so no other client sees Visor come and go', async () => {
  await using rex = await rexFixture();

  await createRexBridge(rex.socket).sessions();

  expect(rex.called('session.attach_all')).toEqual([{ event_scope: 'session' }]);
  expect(rex.called('session.attach')).toEqual([]);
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

test('lists no sessions when Rex leaves its empty list out', async () => {
  await using rex = await rexFixture({ sparse: true });

  expect(await createRexBridge(rex.socket).sessions()).toMatchObject({
    available: true,
    sessions: [],
  });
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

test('takes the terminal back with each size the phone asks for, at its latest', async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);
  const { promise: started, resolve } = Promise.withResolvers<void>();

  const stop = bridge.follow(rex.session, rex.block, { part: () => resolve(), ended: () => {} });

  await started;
  bridge.fit(rex.session, rex.block, { cols: 44, rows: 30 });
  bridge.fit(rex.session, rex.block, { cols: 44, rows: 18 });

  const sizes = () => rex.called('com.superlogical.terminal.resize').map(({ args }) => args);

  await eventually(() => sizes().length === 2);
  stop();

  // Another client, like the Mac, may have claimed the pane between two sizes.
  expect(rex.called('session.own_block')).toEqual(
    sizes().map(() => ({ session_id: rex.session, block_ids: [rex.block], mode: 'take' })),
  );
  expect(sizes()).not.toContainEqual({ columns: 44, rows: 30 });
  expect(sizes().at(-1)).toEqual({ columns: 44, rows: 18 });
});

test("holds the pane tall while a chat view is open, then gives it the phone's latest size", async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);
  const sizes = () => rex.called('com.superlogical.terminal.resize').map(({ args }) => args);
  const tall = { columns: 120, rows: 400 };
  const closeFirst = bridge.openChat(rex.session, rex.block);
  const { promise: started, resolve } = Promise.withResolvers<void>();

  const stop = bridge.follow(rex.session, rex.block, { part: () => resolve(), ended: () => {} });

  await started;
  await eventually(() => sizes().length === 1);
  expect(sizes()).toEqual([tall]);

  bridge.fit(rex.session, rex.block, { cols: 44, rows: 18 });
  await eventually(() => sizes().length === 2);
  expect(sizes().at(-1)).toEqual(tall);

  const closeSecond = bridge.openChat(rex.session, rex.block);

  closeFirst();
  closeSecond();
  await eventually(() => sizes().length === 3);
  stop();

  expect(sizes()).toEqual([tall, tall, { columns: 44, rows: 18 }]);
});

test('types into a terminal', async () => {
  await using rex = await rexFixture();

  await createRexBridge(rex.socket).write(rex.session, rex.block, 'ls\r');

  expect(rex.written).toEqual(['ls\r']);
});

test("reads a pane's status from its program's own record, and an unknown state or none as idle", async () => {
  await using rex = await rexFixture();

  const statusOf = async (block: string) =>
    (await createRexBridge(rex.socket).sessions()).sessions
      .flatMap(({ windows }) => windows.flatMap(({ panes }) => panes))
      .find(({ id }) => id === block)?.status;

  expect(await statusOf(rex.block)).toBe('working');

  rex.report(rex.block, [{ state: 'idle' }, { id: 'task', state: 'working' }]);
  expect(await statusOf(rex.block)).toBe('idle');

  rex.report(rex.block, [{ state: 'working' }, { id: 'task', state: 'blocked' }]);
  expect(await statusOf(rex.block)).toBe('blocked');

  rex.report(rex.block, [{ state: 'done' }, { id: 'task', state: 'error' }]);
  expect(await statusOf(rex.block)).toBe('done');

  rex.report(rex.block, []);
  expect(await statusOf(rex.block)).toBe('idle');
  expect(await statusOf(rex.tab)).toBe('idle');
});

test("says what a blocked program waits for, from the first blocked record, in the program's words", async () => {
  await using rex = await rexFixture();
  const bridge = createRexBridge(rex.socket);

  const waiting = async () => {
    const { status, kind, msg } = await bridge.paneInfo(rex.session, rex.block);

    return { status, kind, msg };
  };

  rex.report(rex.block, [
    { state: 'working', msg: 'Reading the repo' },
    { id: 'task1', state: 'blocked', kind: 'question', msg: 'Which branch?' },
  ]);
  expect(await waiting()).toEqual({ status: 'blocked', kind: 'question', msg: 'Which branch?' });

  rex.report(rex.block, [{ state: 'blocked', kind: 'telepathy' }]);
  expect(await waiting()).toEqual({ status: 'blocked', kind: undefined, msg: undefined });

  rex.report(rex.block, [
    { state: 'done', msg: 'Shipped it' },
    { id: 'task1', state: 'working' },
  ]);
  expect(await waiting()).toEqual({ status: 'done', kind: undefined, msg: 'Shipped it' });
});

test("says when a pane's program changes its status, and only when its status changes", async () => {
  await using rex = await rexFixture();
  const changes: [string, string][] = [];

  const stop = createRexBridge(rex.socket).watch({
    status: (block, status) => changes.push([block, status]),
    ended: () => {},
  });

  await eventually(() => rex.called('session.attach_all').length === 1);

  rex.report(rex.beside, [{ state: 'working' }]);
  await eventually(() => changes.length === 1);
  expect(changes).toEqual([[rex.beside, 'working']]);

  rex.report(rex.beside, [{ state: 'working' }, { id: 'task', state: 'working' }]);
  rex.report(rex.beside, [{ state: 'done' }]);
  await eventually(() => changes.length === 2);
  expect(changes).toEqual([
    [rex.beside, 'working'],
    [rex.beside, 'done'],
  ]);

  stop();
});

test("says when Rex's sessions change: a new program, a newer revision, or a new session", async () => {
  await using rex = await rexFixture();
  const changed: string[] = [];

  const stop = createRexBridge(rex.socket).watch({
    status: () => {},
    sessions: (session) => changed.push(session),
    ended: () => {},
  });

  await eventually(() => rex.called('session.attach_all').length === 1);

  rex.runs(rex.block, { argv0: 'claude' });
  rex.runs(rex.block, { argv0: 'claude' });
  rex.viewChanged(5);
  rex.viewChanged(4);
  rex.viewChanged(5);
  rex.sessionCreated();
  await eventually(() => changed.includes(rex.newSession));

  expect(changed).toEqual([rex.session, rex.session, rex.newSession]);

  stop();
});

test("says when a session moves in Rex's order", async () => {
  await using rex = await rexFixture({ twoSessions: true });
  const bridge = createRexBridge(rex.socket);
  const changed: string[] = [];

  const stop = bridge.watch({
    status: () => {},
    sessions: (session) => changed.push(session),
    ended: () => {},
  });

  await eventually(() => rex.called('session.attach_all').length === 1);
  await bridge.act(rex.newSession, { action: 'move-session', before: rex.session });
  await eventually(() => changed.length === 1);

  expect(changed).toEqual([rex.newSession]);

  stop();
});

test('says a pane that closes while its program works has gone idle', async () => {
  await using rex = await rexFixture();
  const changes: [string, string][] = [];

  const stop = createRexBridge(rex.socket).watch({
    status: (block, status) => changes.push([block, status]),
    ended: () => {},
  });

  await eventually(() => rex.called('session.attach_all').length === 1);

  rex.report(rex.beside, [{ state: 'working' }]);
  await eventually(() => changes.length === 1);

  rex.closes(rex.beside);
  await eventually(() => changes.length === 2);
  expect(changes).toEqual([
    [rex.beside, 'working'],
    [rex.beside, 'idle'],
  ]);

  stop();
});

test('keeps the newest status last when an older read is still answering', async () => {
  await using rex = await rexFixture();
  const changes: string[] = [];

  const stop = createRexBridge(rex.socket).watch({
    status: (_, status) => changes.push(status),
    ended: () => {},
  });

  await eventually(() => rex.called('session.attach_all').length === 1);

  rex.lagStatusBy(80);
  rex.report(rex.tab, [{ state: 'working' }]);
  await eventually(() => rex.called('com.superlogical.terminal.program_status').length === 1);

  rex.lagStatusBy(0);
  rex.report(rex.tab, [{ state: 'done' }]);

  await eventually(() => changes.length === 2);
  expect(changes).toEqual(['working', 'done']);

  stop();
});

test("lets go of Rex when the watch stops before Rex's connection opens", async () => {
  await using rex = await rexFixture();

  createRexBridge(rex.socket).watch({ status: () => {}, ended: () => {} })();

  await eventually(() => rex.controls().opened === 1 && rex.controls().open === 0);
  expect(rex.called('session.attach_all')).toEqual([]);
});

test("reads the end of a pane's output for its card, from the start of a line", async () => {
  await using rex = await rexFixture();

  const screen = await createRexBridge(rex.socket).screen(rex.session, rex.block);
  const lines = screen.vt.split('\r\n');

  expect({ columns: screen.columns, rows: screen.rows }).toEqual({ columns: 80, rows: 24 });
  expect(lines.at(-1)).toBe('line 19999 of what the program printed');
  expect(lines[0]).toMatch(/^line \d+ of what the program printed$/);
  expect(lines.length).toBeLessThan(20_000);
});

test("reads a tall pane's whole screen, though its styled rows run past a card's tail", async () => {
  const row = (line: number) =>
    `\u001b[38;2;200;120;80mline ${line}\u001b[0m ${'\u001b[1mword\u001b[0m '.repeat(40)}`;

  await using rex = await rexFixture({
    output: Array.from({ length: 500 }, (_, line) => row(line)).join('\r\n'),
  });

  const bridge = createRexBridge(rex.socket);
  const { promise: started, resolve } = Promise.withResolvers<void>();
  const closeChat = bridge.openChat(rex.session, rex.block);

  const stop = bridge.follow(rex.session, rex.block, { part: () => resolve(), ended: () => {} });

  await started;
  await eventually(() => rex.called('com.superlogical.terminal.resize').length === 1);

  const screen = await bridge.screen(rex.session, rex.block);

  closeChat();
  stop();

  expect(screen.rows).toBe(400);
  expect(screen.vt).toContain(row(100));
});

test('formats home directory panes with tilde for shells and running programs', async () => {
  const blockId = 'block:00000000-0000-4000-8000-000000000002';
  const tabId = 'block:00000000-0000-4000-8000-000000000005';

  await using rex = await rexFixture({
    processes: {
      [blockId]: { cwd: '/Users/dev', home: '/Users/dev', argv0: '-zsh' },
      [tabId]: { cwd: '/Users/dev', home: '/Users/dev', name: 'agy', argv0: 'agy' },
    },
  });

  const { sessions } = await createRexBridge(rex.socket).sessions();

  const labels = sessions[0]?.windows.flatMap(({ panes }) =>
    panes.map(({ id, label }) => [id, label]),
  );

  expect(labels).toEqual([
    [rex.block, '~'],
    [rex.beside, 'logs'],
    [rex.tab, 'agy · ~'],
  ]);
});

test("names a pane by its own label first, then its program's title", async () => {
  const blockId = 'block:00000000-0000-4000-8000-000000000002';
  const besideId = 'block:00000000-0000-4000-8000-000000000004';

  await using rex = await rexFixture({ titles: { [blockId]: 'vim', [besideId]: 'tail -f' } });

  const { sessions } = await createRexBridge(rex.socket).sessions();

  expect(sessions[0]?.windows.flatMap(({ panes }) => panes.map(({ label }) => label))).toEqual([
    'vim',
    'logs',
    'gemini · visor',
  ]);
});

test('ends the watch when Rex cannot be reached', async () => {
  const ended = Promise.withResolvers<void>();

  createRexBridge('/nonexistent/rex.sock').watch({ status: () => {}, ended: ended.resolve });

  await ended.promise;
});

test('stops reading a screen whose end never comes', async () => {
  await using rex = await rexFixture({ neverEnds: true });

  const screen = await createRexBridge(rex.socket).screen(rex.session, rex.block);

  expect(screen.vt.length).toBeGreaterThan(0);
});
