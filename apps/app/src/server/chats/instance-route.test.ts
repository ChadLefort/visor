import { expect, test } from 'bun:test';

import type { LinkMember } from '@visor/shared/link/link';
import { vmAddress } from '@visor/shared/link/vm-address';

import { createInstanceRoute } from './instance-route';

const TOWER: LinkMember = { url: 'https://tower.example.test', name: 'Tower' };
const MAC: LinkMember = { url: 'https://mac.example.test', name: 'Mac' };
const SHOP: LinkMember = { url: 'https://shop.example.test', name: 'Shop' };

const vmOn = (name: string, machine?: LinkMember): LinkMember => ({
  url: vmAddress({ folder: `/work/${name}`, machine: machine?.url ?? '' }),
  name: `${name} VM${machine ? ` on ${machine.name}` : ''}`,
});

const routeWith = (others: LinkMember[], vms: LinkMember[]) => {
  const unused = async () => {
    throw new Error('Nothing is asked here.');
  };

  return createInstanceRoute({
    link: () => ({
      view: () => ({
        linked: true,
        self: TOWER.url,
        master: TOWER.url,
        members: [TOWER, ...others],
        sync: { todos: true, calendar: true },
        vms,
      }),
      other: (name) =>
        others.find((each) => each.url === name || each.name.toLowerCase() === name.toLowerCase()),
      ask: unused,
      askVm: unused,
      fetchRunBundle: unused,
      fetchVmBundle: unused,
      askFromVm: unused,
      fetchFromVmBundle: unused,
    }),
    self: async () => TOWER,
    here: () => ({
      chatsFor: unused,
      reportFor: unused,
      vmFor: unused,
      vmBundleFor: unused,
      bundleFor: unused,
      repositoryFor: unused,
      callFor: unused,
      callForBundle: unused,
    }),
  });
};

test.each(['shop VM on Mac', 'shop VM', 'shop', 'shop on Mac', '@shop-vm'])(
  '"%s" finds the only VM it can mean',
  (name) => {
    const shop = vmOn('shop', MAC);

    expect(routeWith([MAC], [shop, vmOn('site')]).named(name)).toEqual(shop);
  },
);

test('a short name two VMs share is refused, with both to choose from', () => {
  const here = vmOn('shop');
  const there = vmOn('shop', MAC);
  const route = routeWith([MAC], [here, there]);

  expect(() => route.named('shop')).toThrow(
    'No linked instance or VM is called shop. You can use: Mac, "shop VM", "shop VM on Mac".',
  );
  expect(route.named('shop VM')).toEqual(here);
  expect(route.named('shop on Mac')).toEqual(there);
});

test('a machine named like a VM’s project wins', () => {
  expect(routeWith([SHOP], [vmOn('shop')]).named('shop')).toEqual(SHOP);
});

test('only with nothing to use does the refusal say to link one', () => {
  expect(() => routeWith([], []).named('shop')).toThrow(
    'No linked instance or VM is called shop. Link it in Settings, Instances first.',
  );
});
