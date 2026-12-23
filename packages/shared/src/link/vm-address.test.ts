import { expect, test } from 'bun:test';

import { instanceHandle } from '../composer/mentions';
import { chatPageAt, listedVms, machineOf, seenFrom, vmAddress, vmAt, vmHere } from './vm-address';
import machines from './vm-machine.fixtures.json' with { type: 'json' };

const TOWER = { url: 'https://tower.example.test:3141', name: 'Tower' };

test.each(['', TOWER.url])('a VM on "%s" is found again by its address', (machine) => {
  const folder = '/work/my shop (old)/50%';
  const address = vmAddress({ folder, machine });

  expect(vmAt(address)).toEqual({ folder, machine });
  expect(machineOf(address)).toBe(machine);
  expect(chatPageAt(address, 'chat-1')).toBe(`${machine}/chat/chat-1`);
});

test.each(machines)('$address is on "$machine"', ({ address, machine }) => {
  expect(machineOf(address)).toBe(machine);
});

test('a machine is no VM', () => {
  expect(vmAt(TOWER.url)).toBeUndefined();
  expect(machineOf(TOWER.url)).toBe(TOWER.url);
  expect(chatPageAt(TOWER.url, 'chat-1')).toBe(`${TOWER.url}/chat/chat-1`);
});

test('VMs of folders with the same name say which one they are', () => {
  expect(listedVms(['/work/site', '/play/site', '/work/api']).map(({ name }) => name)).toEqual([
    'work/site VM',
    'play/site VM',
    'api VM',
  ]);
});

test.each([
  {
    folders: ['/a/work/site', '/b/work/site', '/c/play/site'],
    names: ['a/work/site VM', 'b/work/site VM', 'play/site VM'],
  },
  {
    folders: ['/a/work/site', '/b/play/site', '/c/work-site'],
    names: ['a/work/site VM', 'play/site VM', 'c/work-site VM'],
  },
  { folders: ['/work/my site', '/work/my-site'], names: ['work/my site VM', 'work/my-site VM 2'] },
])('every VM of $folders has a handle of its own', ({ folders, names }) => {
  const listed = listedVms(folders).map(({ name }) => name);

  expect(listed).toEqual([...names]);
  expect(new Set(listed.map(instanceHandle)).size).toBe(folders.length);
});

test('another machine sees where a VM is, and a linked address stays as it is', () => {
  const [vm] = listedVms(['/work/site']).map(vmHere);

  if (!vm) throw new Error('No VM is listed.');

  const there = seenFrom(vm, TOWER);

  expect(there).toEqual({ url: `${TOWER.url}/in-vm/work/site`, name: 'site VM on Tower' });
  expect(seenFrom(there, { url: 'https://mac.example.test', name: 'Mac' })).toEqual(there);
  expect(seenFrom(TOWER, { url: 'https://mac.example.test', name: 'Mac' })).toEqual(TOWER);
});
