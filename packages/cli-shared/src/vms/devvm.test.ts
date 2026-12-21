import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { execa } from 'execa';

import { listVms, vmExec } from './devvm';
import type { DevvmRun } from './devvm';

let folder = '';

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'vm-')));
});

afterEach(() => rm(folder, { recursive: true, force: true }));

const listing = (status = 'Running') =>
  JSON.stringify({
    version: 1,
    vms: [
      {
        name: 'devvm-vm-1a2b',
        folder,
        status,
        git: 'clone',
        net: 'allowlist',
        image: 'docker+desktop',
      },
    ],
  });

let printed = '';

const fakeVm = (status?: string) =>
  mock<DevvmRun>(async (command, args, options) => {
    if (command === 'devvm') {
      return { stdout: args[0] === 'ls' ? listing(status) : '', exitCode: 0 };
    }

    const remote = args.at(-1) ?? '';

    // oxlint-disable-next-line visor/comments -- macOS has no setsid
    // macOS has no setsid, and the supervisor only needs it to start a process group.
    const child = execa(
      'bash',
      ['-c', `setsid() { [ "$1" = -- ] && shift; "$@"; }; export -f setsid; ${remote}`],
      {
        reject: false,
        stdin: 'pipe',
      },
    );

    child.stdin?.write(`${Buffer.from(options?.input ?? '').toString('base64')}\n`);

    const result = await child;

    printed = result.stdout;

    return { stdout: '', exitCode: result.exitCode ?? 2 };
  });

it('lists VMs by the folder each mounts, with a desktop when their image has its layer', async () => {
  const run = fakeVm('Stopped');

  expect(await listVms(run)).toEqual([
    {
      name: 'devvm-vm-1a2b',
      folder,
      running: false,
      clone: true,
      network: 'allowlist',
      image: 'docker+desktop',
      desktop: true,
    },
  ]);
});

it('runs argv literally in the folder over ssh and keeps its exit status', async () => {
  const run = fakeVm();

  const argv = [
    'sh',
    '-c',
    'pwd; printf "%s\n" "$1"; exit 7',
    'command',
    "two words; $(false) 'quoted'",
  ];

  expect((await vmExec(folder, folder, argv, {}, run)).exitCode).toBe(7);
  expect(printed).toBe(`${folder}\ntwo words; $(false) 'quoted'`);

  const ssh = run.mock.calls.find(([command]) => command === 'ssh');

  expect(ssh?.[1].slice(-3, -1)).toEqual(['devvm-vm-1a2b', '--']);
  expect(ssh?.[2]).toEqual({ stream: true, heartbeat: true, detached: false });
  expect(run.mock.calls.find(([, args]) => args[0] === 'host')?.[2]).toEqual({ cwd: folder });
});

it('refuses a folder without a VM and a cwd the VM cannot see', async () => {
  const run = fakeVm();

  await expect(vmExec(join(folder, 'other'), folder, ['true'], {}, run)).rejects.toThrow(
    'No VM belongs',
  );
  await expect(vmExec(folder, tmpdir(), ['true'], {}, run)).rejects.toThrow("isn't inside");
  expect(run.mock.calls.some(([command]) => command === 'ssh')).toBe(false);
});
