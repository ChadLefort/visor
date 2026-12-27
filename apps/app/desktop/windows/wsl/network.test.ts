import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { installAvahi } from './network';
import { standInDistro } from './stand-in.fixture';
import { withMirroredNetworking } from './wsl-conf';

const { signal } = new AbortController();

const LOG = 'echo "$(basename "$0") $*" >>"$HOME/calls"';

const installing = async (programs: Record<string, string>) => {
  const distro = await standInDistro(programs, ['sh', 'basename', 'dirname', 'chmod']);
  const publisher = join(distro.root, 'bin/avahi-publish');

  try {
    await Bun.write(publisher, '#!/bin/sh\n');

    const failure = await installAvahi(distro.wsl, 'Ubuntu', signal).then(
      () => undefined,
      (error: unknown) => error,
    );

    const calls = Bun.file(join(distro.home, 'calls'));

    return {
      failure,
      calls: (await calls.exists()) ? (await calls.text()).trim().split('\n') : [],
    };
  } finally {
    await distro.remove();
  }
};

const DELIVERS = `${LOG}; [ "$1" != install ] || chmod +x "$(dirname "$0")/avahi-publish"`;

test('installs Avahi the way the distro does', async () => {
  expect(await installing({ 'apt-get': DELIVERS })).toEqual({
    failure: undefined,
    calls: ['apt-get update', 'apt-get install --yes avahi-utils'],
  });
  expect(await installing({ dnf: DELIVERS, systemctl: LOG })).toEqual({
    failure: undefined,
    calls: ['dnf install --assumeyes avahi avahi-tools', 'systemctl enable --now avahi-daemon'],
  });
});

test('leaves an Avahi that is already there alone', async () => {
  expect(await installing({ 'avahi-publish': 'true', 'apt-get': LOG })).toEqual({
    failure: undefined,
    calls: [],
  });
});

test('says so when nothing installed it', async () => {
  const failed = { code: 'avahi-failed' };

  expect(await installing({})).toMatchObject({ failure: failed, calls: [] });
  expect(await installing({ 'apt-get': 'echo offline >&2; exit 100' })).toMatchObject({
    failure: { ...failed, detail: 'offline' },
  });
});

test('adds mirrored networking to .wslconfig and keeps the rest as it was', () => {
  expect(withMirroredNetworking('')).toBe('[wsl2]\nnetworkingMode=mirrored\n');
  expect(withMirroredNetworking('[experimental]\r\nsparseVhd=true\r\n')).toBe(
    '[experimental]\r\nsparseVhd=true\r\n\r\n[wsl2]\r\nnetworkingMode=mirrored\r\n',
  );
  expect(
    withMirroredNetworking(
      '[WSL2]\r\nmemory=8GB\r\nNetworkingMode = nat\r\n\r\n[other]\r\nx=1\r\n',
    ),
  ).toBe('[WSL2]\r\nnetworkingMode=mirrored\r\nmemory=8GB\r\n\r\n[other]\r\nx=1\r\n');
});
