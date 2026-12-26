import { basename, join } from 'node:path';

import { RequestError } from '@visor/shared/responses';
import type { Vm, VmAction } from '@visor/shared/vms/vm-protocol';

import type { Vms } from '~/server/vms/route';

const DELETE_MS = 2500;

const initialVms = (home: string): Vm[] => [
  {
    name: 'test-chambers-vm',
    folder: join(home, 'development', 'test-chambers'),
    running: true,
    clone: true,
    network: 'allowlist',
    image: 'devvm-ubuntu:24.04',
    desktop: true,
  },
  {
    name: 'development-vm',
    folder: join(home, 'development'),
    running: true,
    clone: false,
    network: 'internet',
    image: 'devvm-ubuntu:24.04',
    desktop: false,
  },
  {
    name: 'portal-sandbox',
    folder: join(home, 'vms', 'portal-sandbox'),
    running: false,
    clone: false,
    network: 'none',
    image: 'devvm-debian:12',
    desktop: false,
  },
];

const actOn = (places: Vm[][], vm: Vm, action: VmAction) => {
  switch (action) {
    case 'start':
    case 'restart':
    case 'rebuild':
      vm.running = true;

      return { ...vm };
    case 'stop': {
      const stopped = vm.running;

      vm.running = false;

      return { stopped };
    }
    case 'remove': {
      for (const items of places) {
        const index = items.indexOf(vm);

        if (index >= 0) items.splice(index, 1);
      }

      return { removed: true as const };
    }
    case 'fetch':
      return {
        repos: [
          { path: vm.folder, remote: 'vm', branches: ['fix/login-redirect', 'feat/vm-cache'] },
        ],
        branches: [
          { name: 'fix/login-redirect', repos: [vm.folder] },
          { name: 'feat/vm-cache', repos: [vm.folder] },
        ],
      };
  }
};

export const ownVm = (folder: string, clone: boolean): Vm => ({
  name: basename(folder),
  folder,
  running: true,
  clone,
  network: 'allowlist',
  image: 'devvm-ubuntu:24.04',
  desktop: false,
});

export const createDemoVms = (home: string, made: Vm[] = []): Vms => {
  const places = [initialVms(home), made];

  const find = (folder: string) => {
    const vm = places.flat().find((entry) => entry.folder === folder);

    if (!vm) throw new RequestError('not-found', `No VM belongs to ${folder}.`);

    return vm;
  };

  return {
    list: async () => places.flat().map((vm) => ({ ...vm })),
    desktop: async (folder) => {
      const vm = find(folder);

      if (!vm.desktop) throw new RequestError('invalid-request', `${vm.name} has no desktop.`);

      return { host: '127.0.0.1' as const, port: 5901, password: 'demopass' };
    },
    bringBack: async (folder) => {
      const vm = find(folder);

      if (!vm.clone) {
        throw new RequestError('invalid-request', `${vm.name} works on this computer’s files.`);
      }

      if (made.includes(vm)) {
        return { message: `Brought 1 commit back to ${vm.name}` };
      }

      return {
        message: 'Brought back devvm/main (2 commits)',
        detail: `To merge one, run git merge devvm/main in ${folder}.`,
      };
    },
    act: async (action, folder) => {
      const vm = find(folder);

      if (action === 'remove' && made.includes(vm)) await Bun.sleep(DELETE_MS);

      return actOn(places, vm, action);
    },
  };
};
