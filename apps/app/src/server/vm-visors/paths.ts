import { join } from 'node:path';

const visorsRoot = (profile: string) => join(profile, 'vm-visors');

export const vmPackageName = (version: string, cpu: string) => `Visor-VM-${version}-${cpu}.tar.gz`;

export const vmPackagePath = (profile: string) => join(visorsRoot(profile), 'visor.tar.gz');

export const vmPackageRecordPath = (profile: string) => join(visorsRoot(profile), 'visor.json');

export const vmChatsPath = (profile: string) => join(visorsRoot(profile), 'chats.json');

export const vmStartsPath = (profile: string) => join(visorsRoot(profile), 'starting.json');

export const vmUndeliveredPath = (profile: string) => join(visorsRoot(profile), 'undelivered.json');

export const vmFilesPath = (profile: string) => join(visorsRoot(profile), 'files.json');

export const vmWorktreesPath = (profile: string) => join(visorsRoot(profile), 'worktrees.json');

export const vmPortsPath = (profile: string) => join(visorsRoot(profile), 'ports.json');

export const vmMemoryPath = (profile: string) => join(visorsRoot(profile), 'memory.json');

export const cronsVmPath = (profile: string) => join(profile, 'vms', 'crons');

export const vmPasswordPath = (profile: string, vm: string) =>
  join(visorsRoot(profile), `${vm}.password`);
