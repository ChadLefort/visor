import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { PortRange } from '@visor/shared/network';

import { vmPortsPath } from './paths';
import { createVmPorts } from './vm-ports';

let profile: string;

beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), 'visor-vm-ports-'));
});

afterEach(async () => {
  await rm(profile, { recursive: true, force: true });
});

const open = (names: string[], owners: PortRange, unread: string[] = []) =>
  createVmPorts({
    profile,
    owners: async () => owners,
    vms: async (_signal, { whole = false } = {}) =>
      [...names, ...(whole ? unread : [])].map((name) => ({
        name,
        folder: unread.includes(name) ? '' : `/work/${name}`,
        running: true,
        clone: true,
        network: 'internet',
        image: 'base',
        desktop: false,
      })),
  });

const savedPorts = async () => Object.keys(await Bun.file(vmPortsPath(profile)).json());

it('gives each VM ports no other has, keeps them, and reuses those of a VM that is gone', async () => {
  const names = ['one', 'two', 'three'];
  const range = { min: 3000, max: 3999 };
  const { portsOf: ports } = open(names, range);

  expect(await Promise.all([ports('one'), ports('two')])).toEqual([
    { min: 3960, max: 3999 },
    { min: 3920, max: 3959 },
  ]);
  expect(await open(names, range).portsOf('one')).toEqual({ min: 3960, max: 3999 });

  names.shift();

  expect(await ports('three')).toEqual({ min: 3960, max: 3999 });
});

it('says so when every port is taken, and keeps what it gave', async () => {
  const names = ['one', 'two', 'three'];
  const { portsOf: ports } = open(names, { min: 3000, max: 3049 });

  await ports('one');
  expect(await ports('two')).toEqual({ min: 3000, max: 3009 });
  await expect(ports('three')).rejects.toThrow('Every port for dev servers in VMs is taken');
  expect(await ports('one')).toEqual({ min: 3010, max: 3049 });

  names.splice(1, 1);

  expect(await ports('three')).toEqual({ min: 3000, max: 3009 });
});

it('frees the ports of a deleted VM while devvm lists another without its folder', async () => {
  const range = { min: 3000, max: 3999 };

  const before = open(['one', 'gone'], range);

  await Promise.all([before.portsOf('one'), before.portsOf('gone')]);

  const { portsOf, forgetGone } = open(['two'], range, ['one']);

  expect(await portsOf('two')).toEqual({ min: 3920, max: 3959 });
  await forgetGone();
  expect(await savedPorts()).toEqual(['one', 'two']);
});

it('forgets the ports of a VM that is gone', async () => {
  const names = ['one', 'two'];
  const { portsOf, forgetGone } = open(names, { min: 3000, max: 3999 });

  await Promise.all([portsOf('one'), portsOf('two')]);
  names.shift();
  await forgetGone();

  expect(await savedPorts()).toEqual(['two']);
});
