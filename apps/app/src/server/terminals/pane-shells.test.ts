import { expect, test } from 'bun:test';
import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PANE_TERMINAL } from '@visor/shared/terminal/terminals';
import type { PaneShellPlace } from '@visor/shared/terminal/terminals';

import { vmSshCommand } from '~/server/vms/ssh';

import { createPaneShells } from './pane-shells';
import { createTerminals } from './sessions';

const KNOWN = tmpdir();

type Shell = {
  working?: boolean;
  id: string;
  folder: string;
  watched: boolean;
  unwatchedSince: number;
  busy: boolean;
};

const MAC = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';

const VM_FOLDER = '/work/shop.worktrees/fix';

const vmChats = {
  holds: async (key: string) => key === 'TEST-2' || key === 'TEST-3',
  chatInVm: async (key: string) =>
    key === 'TEST-2' ? { vm: VM_FOLDER, workspace: `/in-vm${VM_FOLDER}` } : undefined,
  vmHolding: async (directory: string) => (directory.startsWith(VM_FOLDER) ? VM_FOLDER : undefined),
};

const shells = (open: Shell[] = []) => {
  const closed: string[] = [];
  const clock = { now: 60_000 };

  const panes = createPaneShells({
    terminals: {
      close: (id) => {
        closed.push(id);
        open.splice(
          open.findIndex((shell) => shell.id === id),
          1,
        );
      },
      shells: () => open,
      folder: (id) => open.find((shell) => shell.id === id)?.folder,
      working: async (id) => open.find((shell) => shell.id === id)?.working ?? false,
      foreground: async (id) =>
        id === 'home' ? { pid: 7, program: 'zsh', cwd: tmpdir() } : undefined,
    },
    workingDirectory: async (key) => {
      if (key !== 'TEST-1') throw new Error('No such conversation.');

      return '/work/visor';
    },
    known: async (folder) => folder === KNOWN,
    vmChats,
    listVms: async () => [
      {
        name: 'shop-fix',
        folder: VM_FOLDER,
        running: true,
        clone: false,
        network: 'allowlist',
        image: 'default',
        desktop: false,
      },
    ],
    home: () => '/Users/owner',
    limit: 3,
    agentLimit: 1,
    now: () => clock.now,
  });

  const start = (place: PaneShellPlace, host = MAC, agent = false) =>
    panes.start({ place, host, agent });

  return { panes, start, open, closed, clock };
};

const pane = (letter: string, extra: Partial<Shell> = {}): Shell => ({
  id: `pane-${letter.repeat(16)}`,
  folder: '/Users/owner',
  watched: true,
  unwatchedSince: 0,
  busy: false,
  ...extra,
});

test('each pane shell gets an id of its own and the folder its place names, and starts nothing until it is opened', async () => {
  const { panes, start, open } = shells();
  const home = await start({ kind: 'home' });
  const chat = await start({ kind: 'conversation', key: 'TEST-1' });

  if ('error' in home || 'error' in chat) throw new Error('A pane shell was refused.');

  expect(home).toEqual({ id: expect.stringMatching(PANE_TERMINAL), folder: '/Users/owner' });
  expect(chat).toEqual({ id: expect.stringMatching(PANE_TERMINAL), folder: '/work/visor' });
  expect(home.id).not.toBe(chat.id);
  expect(open).toEqual([]);
  expect(panes.folder(chat.id)).toBe('/work/visor');
  expect(panes.folder('pane-0000000000000000')).toBeUndefined();
});

test('a shell opens where another terminal is now, and at home when that terminal is gone', async () => {
  const { start } = shells();

  expect(await start({ kind: 'here', from: 'home' })).toMatchObject({ folder: tmpdir() });
  expect(await start({ kind: 'here', from: 'pane-0000000000000000' })).toMatchObject({
    folder: '/Users/owner',
  });
});

test('a folder that is gone, and a conversation nobody knows, open at home', async () => {
  const { start } = shells();

  expect(await start({ kind: 'folder', path: '/no/such/folder' })).toMatchObject({
    folder: '/Users/owner',
  });
  expect(await start({ kind: 'conversation', key: 'TEST-9' })).toMatchObject({
    folder: '/Users/owner',
  });
  expect(await start({ kind: 'conversation', key: '../etc' })).toMatchObject({
    folder: '/Users/owner',
  });
});

test('a chat that works in a VM opens in the VM, whether its key or its folder names it', async () => {
  const { panes, start } = shells();

  for (const place of [
    { kind: 'conversation', key: 'TEST-2' },
    { kind: 'folder', path: `/in-vm${VM_FOLDER}` },
  ] as const) {
    const opened = await start(place);

    if ('error' in opened) throw new Error(opened.error);

    expect(panes.consumeCommand(opened.id)).toBe(vmSshCommand('shop-fix', VM_FOLDER));
  }
});

test('a chat whose VM is not there yet is refused instead of opening on this computer', async () => {
  const { start } = shells();

  expect(await start({ kind: 'conversation', key: 'TEST-3' })).toMatchObject({ status: 404 });
  expect(await start({ kind: 'folder', path: '/in-vm/work/other' })).toMatchObject({ status: 404 });
});

test('a folder named from wherever the server runs opens at home', async () => {
  const { start } = shells();

  expect(await start({ kind: 'folder', path: '.' })).toMatchObject({
    folder: '/Users/owner',
  });
  expect(await start({ kind: 'folder', path: '../..' })).toMatchObject({
    folder: '/Users/owner',
  });
});

test('a folder opens only when Visor knows it or one above it, and otherwise at home', async () => {
  const inside = await mkdtemp(join(tmpdir(), 'visor-pane-shells-'));
  const escape = join(inside, 'escape');

  try {
    await symlink('/etc', escape);

    expect(await shells().start({ kind: 'folder', path: inside })).toMatchObject({
      folder: inside,
    });
    expect(await shells().start({ kind: 'folder', path: '/etc' })).toMatchObject({
      folder: '/Users/owner',
    });
    expect(
      await shells().start({ kind: 'folder', path: join(inside, '..', '..', 'etc') }),
    ).toMatchObject({
      folder: '/Users/owner',
    });
    expect(await shells().start({ kind: 'folder', path: escape })).toMatchObject({
      folder: '/Users/owner',
    });
  } finally {
    await rm(inside, { recursive: true, force: true });
  }
});

test('a sweep ends the shells nobody has watched for an hour, and none that is watched or still has work', async () => {
  const { panes, open, closed, clock } = shells([
    pane('a'),
    pane('b', { watched: false, unwatchedSince: 100 }),
    pane('c', { watched: false, unwatchedSince: 100, working: true }),
    pane('d', { watched: false, unwatchedSince: 3_600_000 }),
    { ...pane('e', { watched: false, unwatchedSince: 100 }), id: 'home' },
  ]);

  clock.now = 3_600_100;
  await panes.sweep();

  expect(closed).toEqual([pane('b').id]);
  expect(open.map(({ id }) => id)).toEqual([pane('a').id, pane('c').id, pane('d').id, 'home']);
});

test('a shell opened again while the sweep looks at it stays', async () => {
  const reopened = pane('a', { watched: false, unwatchedSince: 100 });
  const { panes, closed, clock } = shells([reopened]);

  clock.now = 3_600_100;

  const swept = panes.sweep();

  reopened.watched = true;
  await swept;

  expect(closed).toEqual([]);
});

test('after an hour a shell with a background job stays, and one whose startup files ran something ends', async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-pane-shells-')));
  let now = Date.now();

  await writeFile(join(directory, '.profile'), 'x=$(echo helper-up > /dev/tty; sleep 0.5)\n');

  const terminals = createTerminals({
    shell: '/bin/sh',
    environment: () => ({ PATH: '/usr/bin:/bin', HOME: directory, PS1: '$ ' }),
  });

  const panes = createPaneShells({
    terminals,
    workingDirectory: async () => directory,
    known: async () => true,
    now: () => now,
  });

  const open = async () => {
    const started = await panes.start({ place: { kind: 'folder', path: directory }, host: MAC });

    if ('error' in started) throw new Error(started.error);

    let output = '';
    let shown = () => {};

    terminals.open(started.id, directory, { cols: 80, rows: 24 });

    const leave = terminals.subscribe(started.id, {
      data: (text) => {
        output += text;
        shown();
      },
      exit: () => {},
    });

    const shows = (text: string) =>
      new Promise<void>((resolve) => {
        shown = () => {
          if (output.includes(text)) resolve();
        };
        shown();
      });

    await shows('helper-up');

    const duringStartup = await terminals.working(started.id);

    await shows('$ ');

    return { id: started.id, duringStartup, leave, shows };
  };

  try {
    const [idle, serving] = await Promise.all([open(), open()]);

    expect(idle.duringStartup).toBe(true);

    terminals.write(serving.id, 'sleep 30 & echo job-"up"\n');
    await serving.shows('job-up');
    idle.leave();
    serving.leave();
    now += 60 * 60 * 1000 + 60_000;
    await panes.sweep();

    expect(terminals.shells().map(({ id }) => id)).toEqual([serving.id]);
  } finally {
    terminals.closeAll();
    await rm(directory, { recursive: true, force: true });
  }
});

test('a Mac is told only the shells it named, with what each runs', async () => {
  const { panes, start, open } = shells();
  const mine = await start({ kind: 'home' });
  const theirs = await start({ kind: 'home' }, OTHER);

  if ('error' in mine || 'error' in theirs) throw new Error('A pane shell was refused.');

  expect(await panes.list(MAC)).toEqual([]);

  open.push(
    { ...pane('a'), id: mine.id, watched: false, busy: true },
    { ...pane('b'), id: theirs.id },
  );

  expect(await panes.list(MAC)).toEqual([
    { id: mine.id, folder: '/Users/owner', program: '', busy: true, attached: false },
  ]);

  open.splice(0, 1);

  expect(await panes.list(MAC)).toEqual([]);
});

test('an agent gets fewer shells than the owner, and a closed one gives its place back', async () => {
  const { panes, start } = shells();
  const first = await start({ kind: 'home' }, MAC, true);

  if ('error' in first) throw new Error('A pane shell was refused.');

  expect(await start({ kind: 'home' }, MAC, true)).toEqual({
    error: 'An agent can have 1 terminals open. Close one first.',
  });
  expect(await start({ kind: 'home' })).toMatchObject({ folder: '/Users/owner' });

  panes.forget(first.id);

  expect(await start({ kind: 'home' }, MAC, true)).toMatchObject({ folder: '/Users/owner' });
});

test('at the limit, a shell that was named and never opened gives its room up', async () => {
  const { panes, start, closed, clock } = shells([pane('a', { watched: false }), pane('b')]);
  const named = await start({ kind: 'home' });

  clock.now += 60_000;

  const next = await start({ kind: 'home' });

  if ('error' in named || 'error' in next) throw new Error('A pane shell was refused.');

  expect(panes.folder(named.id)).toBeUndefined();
  expect(panes.folder(next.id)).toBe('/Users/owner');
  expect(closed).toEqual([]);
});

test('at the limit, a shell just named and one nobody watches are not given up for the next one', async () => {
  const { panes, start, closed, clock } = shells([
    pane('a'),
    pane('b', { watched: false, unwatchedSince: 100 }),
  ]);

  const named = await start({ kind: 'home' });

  clock.now += 1000;

  if ('error' in named) throw new Error('A pane shell was refused.');

  expect(await start({ kind: 'home' })).toEqual({
    error: '3 terminals is the most. Close one first.',
  });
  expect(panes.folder(named.id)).toBe('/Users/owner');
  expect(closed).toEqual([]);
});

test('at the limit, watched shells and ones running something stay, and the new one is refused', async () => {
  const { start, closed } = shells([
    pane('a'),
    pane('b'),
    pane('c', { watched: false, busy: true }),
  ]);

  expect(await start({ kind: 'home' })).toEqual({
    error: '3 terminals is the most. Close one first.',
  });
  expect(closed).toEqual([]);
});

test('two pane shells are separate processes with their own folders and output', async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-pane-shells-')));

  const terminals = createTerminals({
    shell: '/bin/sh',
    environment: () => ({ PATH: '/usr/bin:/bin', HOME: directory, PS1: '$ ' }),
  });

  const panes = createPaneShells({
    terminals,
    workingDirectory: async () => directory,
    known: async (folder) => folder === directory || folder === tmpdir(),
  });

  const start = (place: PaneShellPlace) => panes.start({ place, host: MAC });

  const shows = (id: string, text: string) =>
    new Promise<string>((resolve) => {
      let output = '';

      terminals.subscribe(id, {
        data: (data) => {
          output += data;

          if (output.includes(text)) resolve(output);
        },
        exit: () => {},
      });
    });

  try {
    const one = await start({ kind: 'folder', path: directory });
    const other = await start({ kind: 'folder', path: tmpdir() });

    if ('error' in one || 'error' in other) throw new Error('A pane shell was refused.');

    for (const { id } of [one, other]) {
      terminals.open(id, panes.folder(id) ?? '', { cols: 80, rows: 24 });
    }

    terminals.write(one.id, 'MARK=one; echo "in:$MARK:$$"\n');
    terminals.write(other.id, 'echo "in:$MARK:$$"\n');

    const [first, second] = await Promise.all([shows(one.id, 'in:one:'), shows(other.id, 'in::')]);

    expect(panes.folder(one.id)).toBe(directory);
    expect(panes.folder(other.id)).toBe(tmpdir());
    expect(/in:one:(\d+)/.exec(first)?.[1]).not.toBe(/in::(\d+)/.exec(second)?.[1]);
  } finally {
    terminals.closeAll();
    await rm(directory, { recursive: true, force: true });
  }
});
