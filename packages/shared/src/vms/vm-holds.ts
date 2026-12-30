// oxlint-disable-next-line visor/comments -- devvm mounts one folder per VM, at the same path
export const vmHolds = (vm: string, folder: string) => folder === vm || folder.startsWith(`${vm}/`);

export const vmsSharing = <T extends { folder: string; clone: boolean }>(
  vms: readonly T[],
  folder: string,
) => vms.filter((vm) => !vm.clone && vmHolds(vm.folder, folder));
