import { afterEach, expect, mock, test } from 'bun:test';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLI_CAPABILITIES_VERSION } from '@visor/shared/cli-capabilities';

import { capabilitiesProbe, createCliCapabilities } from './capabilities';

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

// A stand-in visor at a path of its own, so the real CLI is never asked.
const fakeCli = async (script: string) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-capabilities-'));
  const command = join(folder, 'visor');

  folders.push(folder);
  await writeFile(command, `#!/bin/sh\n${script}\n`, { mode: 0o755 });

  return command;
};

const reply = { version: CLI_CAPABILITIES_VERSION, cli: { id: 'outside', version: '0.3.0' } };

test('asks the CLI once per build and reads what it offers', async () => {
  const command = await fakeCli(
    `[ "$1" = capabilities ] && echo '${JSON.stringify({ ...reply, capabilities: ['workspaces', 'deploy'] })}'`,
  );

  const read = createCliCapabilities(() => command);

  expect(await read()).toEqual({
    status: 'ready',
    cli: reply.cli,
    capabilities: ['workspaces', 'deploy'],
    others: [],
  });

  // A rebuilt CLI is asked again.
  const probe = mock(async () => ({ ...reply, capabilities: ['workspaces'] }));
  const counted = createCliCapabilities(() => command, probe);

  await counted();
  await counted();
  expect(probe).toHaveBeenCalledTimes(1);
  await utimes(command, new Date(), new Date(Date.now() + 60_000));
  expect(await counted()).toMatchObject({ capabilities: ['workspaces'] });
  expect(probe).toHaveBeenCalledTimes(2);
});

test('an older CLI with no probe offers nothing', async () => {
  const command = await fakeCli(`echo 'Unknown command capabilities' >&2\nexit 1`);

  expect(await createCliCapabilities(() => command)()).toEqual({ status: 'missing' });

  const chatty = await fakeCli(`echo 'Usage: visor <command>'`);

  expect(await createCliCapabilities(() => chatty)()).toEqual({ status: 'missing' });
});

test('a probe that hangs or never starts is asked again, not remembered as missing', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-capabilities-'));

  folders.push(folder);

  // Hangs while the marker is there, as a CLI can on a busy machine, then answers.
  const hanging = join(folder, 'hanging');

  const command = await fakeCli(
    `if [ -e '${hanging}' ]; then sleep 30; fi\necho '${JSON.stringify({ ...reply, capabilities: ['deploy'] })}'`,
  );

  // The hang is cut short, and the answer after it gets the time a busy machine needs to start a CLI.
  const quick = capabilitiesProbe(200);
  const patient = capabilitiesProbe(10_000);
  let asked = 0;

  const read = createCliCapabilities(
    () => command,
    (...args) => (asked++ ? patient : quick)(...args),
  );

  await writeFile(hanging, '');
  expect(await read()).toEqual({ status: 'missing' });
  await rm(hanging);
  expect(await read()).toMatchObject({ status: 'ready', capabilities: ['deploy'] });

  // A probe that throws, like a spawn that failed, is tried again too.
  const flaky = mock<() => Promise<unknown>>()
    .mockRejectedValueOnce(new Error('spawn failed'))
    .mockResolvedValue({ ...reply, capabilities: ['workspaces'] });

  const retried = createCliCapabilities(() => command, flaky);

  expect(await retried()).toEqual({ status: 'missing' });
  expect(await retried()).toMatchObject({ status: 'ready', capabilities: ['workspaces'] });
  expect(flaky).toHaveBeenCalledTimes(2);
});

test('a CLI on a newer contract version is unsupported', async () => {
  const command = await fakeCli(
    `echo '${JSON.stringify({ ...reply, version: CLI_CAPABILITIES_VERSION + 1, capabilities: ['deploy'] })}'`,
  );

  expect(await createCliCapabilities(() => command)()).toEqual({
    status: 'unsupported',
    version: CLI_CAPABILITIES_VERSION + 1,
  });
});

test('no CLI, or one that was never built, offers nothing and is never run', async () => {
  const probe = mock(async () => reply);

  const unbuilt = createCliCapabilities(() => {
    throw new Error('Cannot locate the visor CLI.');
  }, probe);

  expect(await unbuilt()).toEqual({ status: 'missing' });
  expect(await createCliCapabilities(() => '/nowhere/visor', probe)()).toEqual({
    status: 'missing',
  });
  expect(probe).not.toHaveBeenCalled();
});
