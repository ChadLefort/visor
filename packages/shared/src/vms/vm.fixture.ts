import type { Vm } from './vm-protocol';

export const fixtureVm = (changes: Partial<Vm> = {}): Vm => ({
  name: 'devvm-shop',
  folder: '/work/shop',
  running: true,
  clone: true,
  network: 'allowlist',
  image: 'base',
  ...changes,
});
