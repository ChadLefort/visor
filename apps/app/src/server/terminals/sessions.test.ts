import { expect, test } from 'bun:test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { TerminalChatStatus } from '@visor/shared/terminal/terminal-harness';

import { createTerminals } from './sessions';
import type { Terminals } from './sessions';

const view = (terminals: Terminals, id: string) => {
  let output = '';
  let shown = () => {};
  const exited = Promise.withResolvers<void>();

  terminals.subscribe(id, {
    data: (text) => {
      output += text;
      shown();
    },
    exit: exited.resolve,
  });

  return {
    exited: exited.promise,
    shows: (text: string) =>
      new Promise<void>((resolve) => {
        shown = () => {
          if (output.includes(text)) resolve();
        };
        shown();
      }),
  };
};

const fixture = async (detect?: (pid: number) => Promise<{ pid: number; program: string }>) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-terminal-')));

  const terminals = createTerminals({
    shell: '/bin/sh',
    environment: () => ({ PATH: '/usr/bin:/bin', HOME: directory, PS1: '$ ' }),
    detect,
  });

  return { directory, terminals };
};

test('a shell runs in its directory and replays recent output to a new viewer', async () => {
  const { directory, terminals } = await fixture();

  try {
    terminals.open('home', directory, { cols: 80, rows: 24 });

    const first = view(terminals, 'home');

    terminals.write('home', 'pwd\n');
    await first.shows(directory);

    let second = '';

    terminals.subscribe('home', { data: (text) => (second += text), exit: () => {} });

    expect(second).toContain(directory);
  } finally {
    terminals.closeAll();
    await rm(directory, { recursive: true, force: true });
  }
});

test('a shell is in control of its terminal, which Ctrl+C and a resize need to reach what it runs', async () => {
  const { directory, terminals } = await fixture();

  try {
    terminals.open('home', directory, { cols: 80, rows: 24 });

    const viewer = view(terminals, 'home');

    terminals.write('home', ': < /dev/tty && echo "in control:$((6 * 7))"\n');
    await viewer.shows('in control:42');
  } finally {
    terminals.closeAll();
    await rm(directory, { recursive: true, force: true });
  }
});

test('opening again reuses the running shell, and exiting tells viewers', async () => {
  const { directory, terminals } = await fixture();

  try {
    terminals.open('home', directory, { cols: 80, rows: 24 });

    const viewer = view(terminals, 'home');

    terminals.write('home', 'MARK=kept\n');

    expect(terminals.open('home', join(directory, 'worktree'), { cols: 100, rows: 30 })).toBe(
      directory,
    );
    terminals.write('home', 'echo "value:$MARK"\n');
    await viewer.shows('value:kept');

    terminals.write('home', 'exit\n');
    await viewer.exited;

    let late = false;

    terminals.subscribe('home', { data: () => {}, exit: () => (late = true) });

    expect(late).toBe(true);
  } finally {
    terminals.closeAll();
    await rm(directory, { recursive: true, force: true });
  }
});

test('a watcher hears what each open shell runs, now and as it changes, and none once it ends', async () => {
  const { directory, terminals } = await fixture(async (pid) => ({ pid, program: 'claude' }));
  const heard: [string, TerminalChatStatus['harness']][] = [];
  let changed = () => {};

  const hears = (count: number) =>
    new Promise<void>((resolve) => {
      changed = () => {
        if (heard.length >= count) resolve();
      };
      changed();
    });

  const stop = terminals.watchHarnesses((id, status) => {
    heard.push([id, status.harness]);
    changed();
  });

  try {
    terminals.open('home', directory, { cols: 80, rows: 24 });
    await hears(1);

    const later: [string, TerminalChatStatus['harness']][] = [];

    terminals.watchHarnesses((id, status) => later.push([id, status.harness]))();

    terminals.write('home', 'exit\n');
    await hears(2);

    expect(heard).toEqual([
      ['home', 'claude'],
      ['home', null],
    ]);
    expect(later).toEqual([['home', 'claude']]);
  } finally {
    stop();
    terminals.closeAll();
    await rm(directory, { recursive: true, force: true });
  }
});

test('a viewer hears where the shell is and whether it runs something, after its replay and on each change', async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-terminal-')));
  let front = { program: 'sh', child: false };
  let folder = directory;

  const terminals = createTerminals({
    shell: '/bin/sh',
    environment: () => ({ PATH: '/usr/bin:/bin', HOME: directory, PS1: '$ ' }),
    detect: async (pid) => ({ pid: front.child ? pid + 1 : pid, program: front.program }),
    cwd: async () => folder,
    home: () => directory,
  });

  const states: string[] = [];
  let changed = () => {};

  const settlesOn = (state: string) =>
    new Promise<void>((resolve) => {
      changed = () => {
        if (states.at(-1) === state) resolve();
      };
      changed();
    });

  try {
    terminals.open('home', directory, { cols: 80, rows: 24 });
    terminals.subscribe('home', {
      data: () => {},
      exit: () => {},
      foreground: ({ program, label, busy }) => {
        states.push(`${program} ${label} ${busy ? 'busy' : 'idle'}`);
        changed();
      },
    });
    await settlesOn('sh ~ idle');

    folder = join(directory, 'work');
    terminals.write('home', '\n');
    await settlesOn('sh ~/work idle');

    front = { program: 'make', child: true };
    folder = '/elsewhere';
    terminals.write('home', '\n');
    await settlesOn('make ~/work busy');

    front = { program: 'sh', child: false };
    terminals.write('home', '\n');
    await settlesOn('sh /elsewhere idle');

    const late: string[] = [];

    terminals.subscribe('home', {
      data: () => late.push('replay'),
      exit: () => {},
      foreground: ({ label }) => late.push(label),
    });

    expect(late).toEqual(['replay', '/elsewhere']);
    expect(terminals.shells()).toEqual([
      { id: 'home', watched: true, unwatchedSince: expect.any(Number), busy: false },
    ]);
  } finally {
    terminals.closeAll();
    await rm(directory, { recursive: true, force: true });
  }
});

test('the foreground program is the shell until it runs one, and a CLI a runtime launches goes by its own name', async () => {
  const { directory, terminals } = await fixture();

  try {
    await writeFile(
      join(directory, 'claude'),
      "console.log('harness-up');\nsetTimeout(() => {}, 30_000);\n",
    );
    terminals.open('home', directory, { cols: 80, rows: 24 });

    const viewer = view(terminals, 'home');

    await viewer.shows('$ ');
    expect(await terminals.foreground('home')).toMatchObject({ program: 'sh', busy: false });

    terminals.write('home', `PATH="${dirname(process.execPath)}:$PATH" bun ./claude\n`);
    await viewer.shows('harness-up');
    expect(await terminals.foreground('home')).toMatchObject({ program: 'claude', busy: true });
  } finally {
    terminals.closeAll();
    await rm(directory, { recursive: true, force: true });
  }
});

test.each([
  ['what its prompt and startup files read', 'x=$(echo helper-up > /dev/tty; exec sleep 30)'],
  ['a job in the background', 'sleep 30 & echo helper-"up"'],
])('the shell stays in front of %s', async (_name, command) => {
  const { directory, terminals } = await fixture();

  try {
    terminals.open('home', directory, { cols: 80, rows: 24 });

    const viewer = view(terminals, 'home');

    await viewer.shows('$ ');
    terminals.write('home', `${command}\n`);
    await viewer.shows('\nhelper-up');
    expect(await terminals.foreground('home')).toMatchObject({ program: 'sh', busy: false });
  } finally {
    terminals.closeAll();
    await rm(directory, { recursive: true, force: true });
  }
});
