import { join } from 'node:path';

import { RequestError } from '@visor/shared/responses';
import type { Vm, VmAction } from '@visor/shared/vms/vm-protocol';

import type { Vms } from '~/server/vms/route';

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

export const createDemoVms = (home: string): Vms => {
  const items = initialVms(home);

  const find = (folder: string) => {
    const vm = items.find((entry) => entry.folder === folder);

    if (!vm) throw new RequestError('not-found', `No VM belongs to ${folder}.`);

    return vm;
  };

  return {
    list: async () => items.map((vm) => ({ ...vm })),
    create: async ({ name, network }) => {
      const folder = join(home, 'vms', name);
      const existing = items.find((entry) => entry.folder === folder);

      if (existing) return { ...existing };

      const created: Vm = {
        name,
        folder,
        running: true,
        clone: false,
        network,
        image: 'devvm-ubuntu:24.04',
        desktop: false,
      };

      items.push(created);

      return { ...created };
    },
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

      return {
        message: 'Brought back devvm/main (2 commits)',
        detail: `To merge one, run git merge devvm/main in ${folder}.`,
      };
    },
    act: async (action: VmAction, folder: string) => {
      const vm = find(folder);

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
          const index = items.indexOf(vm);

          if (index >= 0) items.splice(index, 1);

          return { removed: true as const };
        }
        case 'fetch':
          return {
            repos: [
              { path: folder, remote: 'vm', branches: ['fix/login-redirect', 'feat/vm-cache'] },
            ],
            branches: [
              { name: 'fix/login-redirect', repos: [folder] },
              { name: 'feat/vm-cache', repos: [folder] },
            ],
          };
      }
    },
  };
};
