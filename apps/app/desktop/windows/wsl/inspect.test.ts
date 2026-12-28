import { expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import type { Wsl } from './command';
import { inspectDistro } from './inspect';
import { standInDistro } from './stand-in.fixture';

const UBUNTU = {
  id: `case "$1 $STAND_IN_USER" in "-u root") echo 0 ;; "-u "*) echo 1000 ;; *) echo "$STAND_IN_USER" ;; esac`,
  uname: 'echo x86_64',
  getconf: 'echo glibc 2.39',
  getent: 'echo sam:x:1000:1000::/home/sam:/bin/bash',
  git: 'true',
  wslinfo: `[ "$1" = --networking-mode ] && echo nat`,
};

const inspecting = async (programs: Record<string, string>, builds: string[] = []) => {
  const distro = await standInDistro({ ...UBUNTU, ...programs });

  try {
    for (const build of builds) {
      await mkdir(join(distro.home, '.local/share/visor-windows', build), { recursive: true });
    }

    return { home: distro.home, found: await inspectDistro(distro.wsl, 'Ubuntu') };
  } finally {
    await distro.remove();
  }
};

test('a distro that opens as root is used as its first ordinary user', async () => {
  const builds = ['0.1.0-aaaaaaaaaaaa', '0.2.0-bbbbbbbbbbbb'];
  const { home, found } = await inspecting({}, builds);

  expect(found).toEqual({
    kind: 'ready',
    distro: 'Ubuntu',
    user: 'sam',
    home,
    arch: 'x64',
    builds,
    network: { mirrored: false, avahi: false },
  });
});

test('says what keeps a distro off the network, also on a WSL that can’t tell', async () => {
  const networkWith = async (programs: Record<string, string>) =>
    (await inspecting(programs)).found;

  expect(await networkWith({ wslinfo: 'echo mirrored', 'avahi-publish': 'true' })).toMatchObject({
    network: { mirrored: true, avahi: true },
  });
  expect(await networkWith({ wslinfo: 'exit 1' })).toMatchObject({
    network: { mirrored: false, avahi: false },
  });
});

test('a new distro with only root needs a user', async () => {
  const { found } = await inspecting({ getent: 'exit 2' });

  expect(found).toEqual({ kind: 'needs-user' });
});

test('says why Visor cannot run in a distro', async () => {
  await expect(inspecting({ uname: 'echo riscv64' })).rejects.toMatchObject({
    code: 'unsupported-distro',
    detail: 'riscv64',
  });
  await expect(inspecting({ getconf: 'exit 1' })).rejects.toMatchObject({
    code: 'unsupported-distro',
  });
  await expect(inspecting({ id: 'exit 1' })).rejects.toMatchObject({ code: 'distro-failed' });
});

test('a distro that an old WSL cannot start says WSL needs an update', async () => {
  const failing = (version: string): Wsl => ({
    run: async ({ args }) =>
      args[0] === '--version'
        ? { exitCode: 0, stdout: `WSL version: ${version}`, stderr: '' }
        : { exitCode: -1, stdout: 'Error code: Wsl/Service/E_UNEXPECTED', stderr: '' },
    hold: () => ({ ended: Promise.resolve(), tell: () => {}, release: () => {} }),
  });

  await expect(inspectDistro(failing('2.4.11.0'), 'Ubuntu')).rejects.toMatchObject({
    code: 'wsl-outdated',
  });
  await expect(inspectDistro(failing('2.5.1.0'), 'Ubuntu')).rejects.toMatchObject({
    code: 'distro-failed',
  });
});
