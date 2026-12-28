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
    vms: async (_signal, { whole = false } = {}) => {
      if (whole && unread.length) throw new Error(`devvm can’t read ${unread.join()}.`);

      return names.map((name) => ({
        name,
        folder: `/work/${name}`,
        running: true,
        clone: true,
        network: 'internet',
        image: 'base',
        desktop: false,
      }));
    },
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

it('keeps the ports of a VM that devvm can’t read, and still gives others theirs', async () => {
  const range = { min: 3000, max: 3999 };

  await open(['one'], range).portsOf('one');

  const { portsOf, forgetGone } = open(['two'], range, ['one']);

  expect(await portsOf('two')).toEqual({ min: 3920, max: 3959 });
  await expect(forgetGone()).rejects.toThrow('can’t read one');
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
