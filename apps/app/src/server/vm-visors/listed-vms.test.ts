import { afterEach, expect, mock, setSystemTime, test } from 'bun:test';

import { createListedVms } from './listed-vms';
import { cronsVmPath } from './paths';

afterEach(() => {
  setSystemTime();
});

const vm = (folder: string) => ({
  name: 'devvm-fixture',
  folder,
  running: false,
  clone: true,
  network: 'internet' as const,
  image: 'base' as const,
  desktop: false,
});

const fixture = () => {
  const folders = ['/work/shop', '/work/api', cronsVmPath('/profile')];
  const changed = mock(() => {});
  const vms = mock(async () => folders.map(vm));
  const listed = createListedVms({ profile: '/profile', vms, watch: () => {}, changed });

  return { folders, changed, vms, listed };
};

test('the VM crons without a project share is never listed', async () => {
  const { listed } = fixture();

  await listed.load();
  expect(listed.last().map(({ name }) => name)).toEqual(['api VM', 'shop VM']);
  expect(await listed.holds('/work/shop')).toBe(true);
  expect(await listed.holds(cronsVmPath('/profile'))).toBe(false);
});

test('a VM made since the last look is found, and only a change is passed on', async () => {
  const { folders, changed, listed } = fixture();

  await listed.load();
  await listed.readAgain();
  expect(changed).toHaveBeenCalledTimes(1);

  folders.push('/work/site');
  expect(await listed.holds('/work/site')).toBe(true);
  expect(changed).toHaveBeenCalledTimes(2);
});

test('the list is kept, however often it is looked at, until something says it changed', async () => {
  const { folders, vms, listed } = fixture();

  await listed.load();
  setSystemTime(Date.now() + 24 * 60 * 60_000);
  await listed.load();
  expect(await listed.holds('/work/shop')).toBe(true);
  expect(await listed.isGone('/work/shop')).toBe(false);
  expect(await listed.isGone('/work/gone')).toBe(true);
  expect(vms).toHaveBeenCalledTimes(1);

  folders.splice(0, 1);
  await listed.readAgain();
  expect(await listed.isGone('/work/shop')).toBe(true);
  expect(vms).toHaveBeenCalledTimes(2);
});

test('once a list is read, looking at it never waits for the next read', async () => {
  const { vms, listed } = fixture();

  await listed.load();

  const slow = Promise.withResolvers<ReturnType<typeof vm>[]>();

  vms.mockImplementationOnce(() => slow.promise);

  const reading = listed.readAgain();

  await listed.load();
  expect(listed.last()).toHaveLength(2);

  slow.resolve([]);
  await reading;
  expect(listed.last()).toEqual([]);
});

test('a read that fails says nothing about which VMs are gone', async () => {
  const { vms, listed } = fixture();

  vms.mockImplementationOnce(async () => {
    throw new Error('devvm failed.');
  });
  await listed.load();
  await listed.load();
  expect(vms).toHaveBeenCalledTimes(1);
  expect(await listed.isGone('/work/shop')).toBe(false);
  expect(await listed.holds('/work/shop')).toBe(true);
});

test('an older read that ends last leaves the newer list', async () => {
  const { vms, listed } = fixture();
  const slow = Promise.withResolvers<ReturnType<typeof vm>[]>();

  vms.mockImplementationOnce(() => slow.promise);

  const older = listed.readAgain();

  await listed.readAgain();
  slow.resolve([]);
  await older;
  expect(listed.last()).toHaveLength(2);
});
