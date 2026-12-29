import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Vm } from '@visor/shared/vms/vm-protocol';
import { eventually } from '@visor/testing/eventually.fixture';

import { givenSkillsRoots } from '~/server/runtime/vm-folder';
import { readSkills } from '~/server/skills/catalog';
import { skillsToGive } from '~/server/skills/given-skills';

import { installSkills, installVisor } from './put';
import type { RunIn } from './put';

const VM: Vm = {
  name: 'devvm-shop',
  folder: '/work/shop',
  running: true,
  clone: false,
  network: 'allowlist',
  image: 'base',
  desktop: false,
};

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'visor-vm-put-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const skill = (name: string, from: string) =>
  `---\nname: ${name}\ndescription: The one from ${from}.\n---\n\nDo it.\n`;

const runIn =
  (home: string): RunIn =>
  async (_vm, command, stdin = 'ignore') => {
    const child = Bun.spawn(['bash', '-c', command], {
      env: { ...process.env, HOME: home },
      stdin,
      stdout: 'pipe',
    });

    const text = await new Response(child.stdout).text();

    expect(await child.exited).toBe(0);

    return text.trim();
  };

it('unpacks the terminal download, which holds one folder, where the VM runs it from', async () => {
  const home = join(root, 'vm');
  const path = join(root, 'visor.tar.gz');

  await Bun.write(join(root, 'visor/apps/app/build.json'), '{}');
  await Bun.$`tar -czf ${path} -C ${root} visor`;
  await installVisor(runIn(home), VM, { path, version: 'one' }, () => {});

  expect(await readdir(join(home, '.visor-vm/visor'))).toEqual(['apps']);
});

it('waits for the Visor it replaces to close, or the next start would keep the old one', async () => {
  const home = join(root, 'vm');
  const path = join(root, 'visor.tar.gz');
  const script = join(root, 'guest-serve.sh');
  const ready = join(root, 'ready');

  await Bun.write(
    script,
    `trap 'sleep 0.5; exit 0' TERM\ntouch '${ready}'\nwhile :; do sleep 0.1; done`,
  );

  const old = Bun.spawn(['bash', script]);

  // oxlint-disable-next-line visor/comments -- macOS has no /proc
  const run: RunIn = (vm, command, stdin) =>
    runIn(home)(
      vm,
      command.replaceAll('"/proc/$pid/cmdline"', '<(ps -ww -o args= -p "$pid")'),
      stdin,
    );

  await eventually(() => Bun.file(ready).exists());
  await Bun.write(join(home, '.visor-vm/pid'), String(old.pid));
  await Bun.write(join(root, 'visor/apps/app/build.json'), '{}');
  await Bun.$`tar -czf ${path} -C ${root} visor`;
  await installVisor(run, VM, { path, version: 'two' }, () => {});

  expect(old.exitCode).toBe(0);
});

it('gives a VM the owner’s skills beside its own, again only once they change', async () => {
  const mine = join(root, 'mine');
  const home = join(root, 'vm');
  const theirs = join(root, 'theirs');
  const running = Bun.spawn(['sleep', '60']);
  let sent = 0;

  const run: RunIn = (vm, command, stdin = 'ignore') => {
    if (stdin !== 'ignore') sent++;

    return runIn(home)(vm, command, stdin);
  };

  const install = async () => installSkills(run, VM, await skillsToGive(mine), () => {});

  await Bun.write(join(mine, 'tidy/SKILL.md'), skill('tidy', 'the owner'));
  await Bun.write(join(mine, 'deploy/SKILL.md'), skill('deploy', 'the owner'));
  await Bun.write(join(mine, 'deploy/run.sh'), '#!/bin/sh');
  await Bun.$`chmod +x ${join(mine, 'deploy/run.sh')}`;
  await Bun.write(join(theirs, 'tidy/SKILL.md'), skill('tidy', 'the VM'));
  await Bun.write(join(home, '.visor-vm/pid'), String(running.pid));

  await install();
  await install();
  expect(sent).toBe(1);

  const given = join(home, '.visor-vm/skills');

  expect((await stat(join(given, 'deploy/run.sh'))).mode & 0o111).toBeGreaterThan(0);

  const inVm = await readSkills(
    theirs,
    givenSkillsRoots({ VISOR_VM_FOLDER: VM.folder, HOME: home }),
  );

  expect(givenSkillsRoots({ HOME: home })).toEqual([]);

  expect(inVm.map(({ name, description }) => [name, description])).toEqual([
    ['deploy', 'The one from the owner.'],
    ['tidy', 'The one from the VM.'],
  ]);

  await rm(join(mine, 'deploy'), { recursive: true });
  await install();

  expect(sent).toBe(2);
  expect(await readdir(given)).toEqual(['tidy']);
  expect(await readdir(theirs)).toEqual(['tidy']);
  expect(running.exitCode).toBeNull();
  running.kill();
});
