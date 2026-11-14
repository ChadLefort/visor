import { expect, test } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createTerminals, type Terminals } from './sessions';

// A viewer of the shell, which can wait for text to show and for the shell to exit.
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

const fixture = async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-terminal-')));

  const terminals = createTerminals({
    shell: '/bin/sh',
    environment: () => ({ PATH: '/usr/bin:/bin', HOME: directory, PS1: '$ ' }),
  });

  return { directory, terminals };
};

test('a shell runs in its folder and replays recent output to a new viewer', async () => {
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

test('opening again reuses the running shell, and exiting tells viewers', async () => {
  const { directory, terminals } = await fixture();

  try {
    terminals.open('home', directory, { cols: 80, rows: 24 });

    const viewer = view(terminals, 'home');

    terminals.write('home', 'MARK=kept\n');

    // A worktree made since keeps the running shell where it started.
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
