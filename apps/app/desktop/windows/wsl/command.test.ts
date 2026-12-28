import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { createWsl } from './command';
import { RECORDED } from './real-wsl.fixture';

const program = (body: string) => createWsl(['/bin/sh', '-c', body, 'wsl']);

const scratch = async (use: (directory: string) => Promise<void>) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-wsl-command-'));

  try {
    await use(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

test('asks wsl.exe for UTF-8, and gives its output, errors and exit code', async () => {
  const wsl = program('printf "%s é $WSL_UTF8" "$*"; echo no >&2; exit 3');

  expect(await wsl.run({ args: ['--exec', 'true'], timeoutMs: 10_000 })).toEqual({
    exitCode: 3,
    stdout: '--exec true é 1',
    stderr: 'no\n',
  });
});

test('reads the UTF-16 an older wsl.exe prints all the same', async () => {
  await scratch(async (directory) => {
    const recorded = join(directory, 'list');

    await Bun.write(recorded, RECORDED.listInUtf16.stdout);

    const { stdout } = await program(`cat '${recorded}'`).run({ args: [], timeoutMs: 10_000 });

    expect(stdout).toBe(RECORDED.list.stdout.toString());
  });
});

test("starts outside the app's folder, which an update has to replace", async () => {
  const { exitCode } = await program(`[ . -ef '${process.cwd()}' ]`).run({
    args: [],
    timeoutMs: 10_000,
  });

  expect(exitCode).toBe(1);
});

test('hands over a script or a file on stdin', async () => {
  await scratch(async (directory) => {
    const file = Bun.file(join(directory, 'file'));

    await file.write('from a file');

    for (const [input, stdout] of [
      ['from a script', 'from a script'],
      [file, 'from a file'],
    ] as const) {
      expect(await program('cat').run({ args: [], input, timeoutMs: 10_000 })).toMatchObject({
        stdout,
      });
    }
  });
});

test('refuses an argument wsl.exe could read as something else', async () => {
  await scratch(async (directory) => {
    const ran = join(directory, 'ran');
    const wsl = program(`touch '${ran}'`);

    for (const argument of ['two words', '"', "'", String.raw`a\b`, '$HOME', 'a\nb', '']) {
      await expect(wsl.run({ args: [argument], timeoutMs: 10_000 })).rejects.toThrow('argument');
      expect(() => wsl.hold([argument], '', () => {})).toThrow('argument');
    }

    expect(await Bun.file(ran).exists()).toBe(false);
  });
});

test('a command that never ends is stopped at its time limit, and fails', async () => {
  const result = await program('exec sleep 600').run({ args: [], timeoutMs: 50 });

  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain('No answer');
});

test('cancelling stops the command', async () => {
  await scratch(async (directory) => {
    const pidFile = Bun.file(join(directory, 'pid'));
    const cancel = new AbortController();

    const running = program(`echo $$ >'${pidFile.name}'; exec sleep 600`).run({
      args: [],
      timeoutMs: 600_000,
      signal: cancel.signal,
    });

    const pid = await eventually(async () =>
      (await pidFile.exists()) ? Number(await pidFile.text()) : 0,
    );

    cancel.abort();
    await expect(running).rejects.toThrow('aborted');
    expect(() => process.kill(pid, 0)).toThrow();
  });
});

test('a hold passes on what it is told, and lasts until it is released', async () => {
  const lines: string[] = [];
  const hold = program('exec cat').hold([], 'one\ntwo\n', (line) => lines.push(line));

  await eventually(() => lines.length === 2);
  expect(lines).toEqual(['one', 'two']);
  expect(await Promise.race([hold.ended.then(() => 'ended'), Bun.sleep(0)])).toBeUndefined();
  hold.release();
  await hold.ended;
});
