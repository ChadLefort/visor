import { expect, mock, test } from 'bun:test';

import { createListedVms } from './listed-vms';
import { cronsVmPath } from './paths';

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

  const listed = createListedVms({
    profile: '/profile',
    vms: async () => folders.map(vm),
    watch: () => {},
    changed,
  });

  return { folders, changed, listed };
};

test('the VM crons without a project share is never listed', async () => {
  const { listed } = fixture();

  expect((await listed.load()).map(({ name }) => name)).toEqual(['api VM', 'shop VM']);
  expect(await listed.holds('/work/shop')).toBe(true);
  expect(await listed.holds(cronsVmPath('/profile'))).toBe(false);
});

test('a VM made since the last look is found, and only a change is passed on', async () => {
  const { folders, changed, listed } = fixture();

  await listed.load();
  await listed.load(true);
  expect(changed).toHaveBeenCalledTimes(1);

  folders.push('/work/site');
  expect(await listed.holds('/work/site')).toBe(true);
  expect(changed).toHaveBeenCalledTimes(2);
});
