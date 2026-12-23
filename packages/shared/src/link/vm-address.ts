import { instanceHandle } from '../composer/mentions';
import { repositoryName } from '../projects/project-groups';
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

export const machineOf = (address: string) => vmAt(address)?.machine ?? address;

export const chatPageAt = (address: string, key: string) => `${machineOf(address)}/chat/${key}`;

export const listedVms = (folders: readonly string[]): LinkedVm[] =>
  folders.map((folder) => {
    const name = runsInLabel(folder);
    const same = (other: string) => instanceHandle(runsInLabel(other)) === instanceHandle(name);
    const parent = folder.slice(0, folder.lastIndexOf('/'));

    return {
      folder,
      name: folders.filter(same).length > 1 ? `${repositoryName(parent)}/${name}` : name,
    };
  });

export const vmHere = ({ folder, name }: LinkedVm): Named => ({
  url: vmAddress({ folder, machine: '' }),
  name,
});

export const seenFrom = ({ url, name }: Named, machine: Named): Named =>
  vmAt(url)?.machine === ''
    ? { url: `${machine.url}${url}`, name: `${name} on ${machine.name}` }
    : { url, name };
