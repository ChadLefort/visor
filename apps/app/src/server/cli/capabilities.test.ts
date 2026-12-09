import { afterEach, expect, test, vi } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLI_CAPABILITIES_VERSION } from '@visor/shared/cli/cli-capabilities';

import { createCliCapabilities } from './capabilities';

const directories: string[] = [];
const named = process.env.VISOR_CLI_PATH;

afterEach(async () => {
  vi.useRealTimers();

  if (named === undefined) delete process.env.VISOR_CLI_PATH;
  else process.env.VISOR_CLI_PATH = named;

  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const useCli = (command: string) => {
  process.env.VISOR_CLI_PATH = command;
};

const scratch = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-capabilities-'));

  directories.push(directory);

  return directory;
};

// A stand-in visor at a path of its own, so the real CLI is never asked.
const fakeCli = async (script: string, mode = 0o755) => {
  const command = join(await scratch(), 'visor');

  await writeFile(command, `#!/bin/sh\n${script}\n`, { mode });

  return command;
};

const reply = { version: CLI_CAPABILITIES_VERSION, cli: { id: 'outside', version: '0.3.0' } };
const answer = (capabilities: string[]) => `echo '${JSON.stringify({ ...reply, capabilities })}'`;

const timesAsked = async (log: string) =>
  existsSync(log) ? (await readFile(log, 'utf8')).split('\n').filter(Boolean).length : 0;

test('asks the CLI once per build and reads what it offers', async () => {
  const log = join(await scratch(), 'asked');

  const command = await fakeCli(
    `echo "$1" >> '${log}'\n[ "$1" = capabilities ] && ${answer(['workspaces', 'deploy'])}`,
  );

  useCli(command);

  const read = createCliCapabilities();

  expect(await read()).toEqual({
    status: 'ready',
    cli: reply.cli,
    capabilities: ['workspaces', 'deploy'],
    others: [],
  });
  await read();
  expect(await timesAsked(log)).toBe(1);
  await utimes(command, new Date(), new Date(Date.now() + 60_000));
  expect(await read()).toMatchObject({ capabilities: ['workspaces', 'deploy'] });
  expect(await timesAsked(log)).toBe(2);
});

test('an older CLI with no probe offers nothing', async () => {
  useCli(await fakeCli(`echo 'Unknown command capabilities' >&2\nexit 1`));
  expect(await createCliCapabilities()()).toEqual({ status: 'missing' });

  useCli(await fakeCli(`echo 'Usage: visor <command>'`));
  expect(await createCliCapabilities()()).toEqual({ status: 'missing' });
});

test('a CLI that hangs is stopped at the probe timeout and asked again', async () => {
  const hangs = join(await scratch(), 'hangs');

  useCli(await fakeCli(`if [ -e '${hangs}' ]; then exec sleep 600; fi\n${answer(['deploy'])}`));

  const read = createCliCapabilities();

  await writeFile(hangs, '');
  // oxlint-disable-next-line visor/comments -- Bun fake timers in nextTimerAsync mode fire the next timer each loop turn
  // Each turn of the event loop runs the next fake timer, so the probe's timeout comes due at once.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }).setTimerTickMode('nextTimerAsync');
  expect(await read()).toEqual({ status: 'missing' });
  vi.useRealTimers();
  await rm(hangs);
  expect(await read()).toMatchObject({ status: 'ready', capabilities: ['deploy'] });
});

test('a probe that is stopped is asked again, not remembered as missing', async () => {
  const killsProbe = join(await scratch(), 'kills-probe');

  useCli(await fakeCli(`if [ -e '${killsProbe}' ]; then kill -9 $$; fi\n${answer(['deploy'])}`));

  const read = createCliCapabilities();

  await writeFile(killsProbe, '');
  expect(await read()).toEqual({ status: 'missing' });
  await rm(killsProbe);
  expect(await read()).toMatchObject({ status: 'ready', capabilities: ['deploy'] });
});

test('a CLI on a newer contract version is unsupported', async () => {
  const command = await fakeCli(
    `echo '${JSON.stringify({ ...reply, version: CLI_CAPABILITIES_VERSION + 1, capabilities: ['deploy'] })}'`,
  );

  useCli(command);
  expect(await createCliCapabilities()()).toEqual({
    status: 'unsupported',
    version: CLI_CAPABILITIES_VERSION + 1,
  });
});

test('an unusable or missing CLI offers nothing and is never run', async () => {
  const log = join(await scratch(), 'asked');
  const read = createCliCapabilities();

  useCli('visor');
  expect(await read()).toEqual({ status: 'missing' });
  useCli('/nowhere/visor');
  expect(await read()).toEqual({ status: 'missing' });
  useCli(await fakeCli(`echo "$1" >> '${log}'\n${answer(['deploy'])}`, 0o644));
  expect(await read()).toEqual({ status: 'missing' });
  expect(await timesAsked(log)).toBe(0);
});
