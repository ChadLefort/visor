import { join } from 'node:path';

import { gitDir } from './git-dir';

const workspaceFilesIn = (directory: string) => ({
  directory,
  state: join(directory, 'managed.json'),
  routing: join(directory, 'managed-routing.json'),
  vm: join(directory, 'managed-vm.json'),
  serviceLog: (service: string) => join(directory, `managed-${service}.log`),
});

export type WorkspaceFiles = ReturnType<typeof workspaceFilesIn>;

export const workspaceFiles = async (workspace: string) =>
  workspaceFilesIn(await gitDir(workspace));
