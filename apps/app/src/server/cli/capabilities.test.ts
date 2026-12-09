import { afterEach, expect, mock, test } from 'bun:test';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLI_CAPABILITIES_VERSION } from '@visor/shared/cli/cli-capabilities';

import { capabilitiesProbe, createCliCapabilities } from './capabilities';

const directories: string[] = [];
const named = process.env.VISOR_CLI_PATH;

afterEach(async () => {
  if (named === undefined) delete process.env.VISOR_CLI_PATH;
  else process.env.VISOR_CLI_PATH = named;

  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const useCli = (command: string) => {
  process.env.VISOR_CLI_PATH = command;
};

// A stand-in visor at a path of its own, so the real CLI is never asked.
const fakeCli = async (script: string) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-capabilities-'));
  const command = join(directory, 'visor');

  directories.push(directory);
  await writeFile(command, `#!/bin/sh\n${script}\n`, { mode: 0o755 });

  return command;
};

const reply = { version: CLI_CAPABILITIES_VERSION, cli: { id: 'outside', version: '0.3.0' } };

test('asks the CLI once per build and reads what it offers', async () => {
  const command = await fakeCli(
    `[ "$1" = capabilities ] && echo '${JSON.stringify({ ...reply, capabilities: ['workspaces', 'deploy'] })}'`,
  );

  useCli(command);

  const read = createCliCapabilities();

  expect(await read()).toEqual({
    status: 'ready',
    cli: reply.cli,
    capabilities: ['workspaces', 'deploy'],
    others: [],
  });

  const probe = mock(async () => ({ ...reply, capabilities: ['workspaces'] }));
  const counted = createCliCapabilities(probe);

  await counted();
  await counted();
  expect(probe).toHaveBeenCalledTimes(1);
  await utimes(command, new Date(), new Date(Date.now() + 60_000));
  expect(await counted()).toMatchObject({ capabilities: ['workspaces'] });
  expect(probe).toHaveBeenCalledTimes(2);
});

test('an older CLI with no probe offers nothing', async () => {
  useCli(await fakeCli(`echo 'Unknown command capabilities' >&2\nexit 1`));
  expect(await createCliCapabilities()()).toEqual({ status: 'missing' });

  useCli(await fakeCli(`echo 'Usage: visor <command>'`));
  expect(await createCliCapabilities()()).toEqual({ status: 'missing' });
});

test('a probe that hangs or never starts is asked again, not remembered as missing', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-capabilities-'));

  directories.push(directory);

  // Hangs while the marker is there, as a CLI can on a busy machine, then answers.
  const hanging = join(directory, 'hanging');

  const command = await fakeCli(
    `if [ -e '${hanging}' ]; then sleep 30; fi\necho '${JSON.stringify({ ...reply, capabilities: ['deploy'] })}'`,
  );

  // The hang is cut short, and the answer after it gets the time a busy machine needs to start a CLI.
  const quick = capabilitiesProbe(200);
  const patient = capabilitiesProbe(10_000);
  let asked = 0;

  useCli(command);

  const read = createCliCapabilities((...args) => (asked++ ? patient : quick)(...args));

  await writeFile(hanging, '');
  expect(await read()).toEqual({ status: 'missing' });
  await rm(hanging);
  expect(await read()).toMatchObject({ status: 'ready', capabilities: ['deploy'] });

  const flaky = mock<() => Promise<unknown>>()
    .mockRejectedValueOnce(new Error('spawn failed'))
    .mockResolvedValue({ ...reply, capabilities: ['workspaces'] });

  const retried = createCliCapabilities(flaky);

  expect(await retried()).toEqual({ status: 'missing' });
  expect(await retried()).toMatchObject({ status: 'ready', capabilities: ['workspaces'] });
  expect(flaky).toHaveBeenCalledTimes(2);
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
  const probe = mock(async () => reply);
  const read = createCliCapabilities(probe);

  useCli('visor');
  expect(await read()).toEqual({ status: 'missing' });
  useCli('/nowhere/visor');
  expect(await read()).toEqual({ status: 'missing' });
  expect(probe).not.toHaveBeenCalled();
});
