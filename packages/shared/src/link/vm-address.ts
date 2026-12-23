import { instanceHandle } from '../composer/mentions';
import { inVm, isInVm, pathInVm } from '../vms/in-vm';
import { runsInLabel } from '../vms/runs-in';
import type { LinkedVm } from './link';

type Named = { url: string; name: string };

type VmPlace = { folder: string; machine: string };

export const vmAddress = ({ folder, machine }: VmPlace) =>
  `${machine}${inVm(folder.split('/').map(encodeURIComponent).join('/'))}`;

export const vmAt = (address: string): VmPlace | undefined => {
  const machine = URL.parse(address)?.origin ?? '';
  const path = address.slice(machine.length);

  if (!isInVm(path)) return undefined;

  try {
    return { machine, folder: decodeURIComponent(pathInVm(path)) };
  } catch {
    return undefined;
  }
};

export const OWN_MACHINE = 'https://this-computer.invalid';

export const machineOf = (address: string) =>
  address === OWN_MACHINE ? '' : (vmAt(address)?.machine ?? address);

export const chatPageAt = (address: string, key: string) => `${machineOf(address)}/chat/${key}`;

const partsOf = (folder: string) => folder.split('/').filter(Boolean);

const clashing = (vms: readonly LinkedVm[]) => {
  const seen = new Map<string, LinkedVm>();
  const same = new Set<LinkedVm>();

  for (const vm of vms) {
    const handle = instanceHandle(vm.name);
    const first = seen.get(handle);

    if (first) same.add(first).add(vm);
    else seen.set(handle, vm);
  }

  return same;
};

const namedAt = (folder: string, depth: number): LinkedVm => {
  const parents = partsOf(folder).slice(-depth, -1);

  return { folder, name: [...parents, runsInLabel(folder)].join('/') };
};

const numbered = (vms: readonly LinkedVm[]) => {
  const taken = new Set<string>();

  return vms.map((vm) => {
    let { name } = vm;

    for (let count = 2; taken.has(instanceHandle(name)); count += 1) name = `${vm.name} ${count}`;

    taken.add(instanceHandle(name));

    return { ...vm, name };
  });
};

export const listedVms = (folders: readonly string[]): LinkedVm[] => {
  const deepest = Math.max(1, ...folders.map((folder) => partsOf(folder).length));
  let vms = folders.map((folder) => namedAt(folder, 1));

  for (let depth = 2; depth <= deepest; depth += 1) {
    const same = clashing(vms);

    vms = vms.map((vm) => (same.has(vm) ? namedAt(vm.folder, depth) : vm));
  }

  return numbered(vms);
};

export const vmHere = ({ folder, name }: LinkedVm): Named => ({
  url: vmAddress({ folder, machine: '' }),
  name,
});

export const seenFrom = ({ url, name }: Named, machine: Named): Named =>
  vmAt(url)?.machine === ''
    ? { url: `${machine.url}${url}`, name: `${name} on ${machine.name}` }
    : { url, name };
