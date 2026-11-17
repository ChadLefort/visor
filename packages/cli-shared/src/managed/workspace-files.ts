import { join } from 'node:path';

import { gitDir } from './git-dir';

/** The files visor keeps in a worktree's Git folder, as docs/internal/managed-protocol.md lists them. */
export const workspaceFilesIn = (directory: string) => ({
  directory,
  state: join(directory, 'managed.json'),
  routing: join(directory, 'managed-routing.json'),
  container: join(directory, 'managed-container.json'),
  compose: join(directory, 'managed-compose.json'),
  devcontainer: join(directory, 'devcontainer.json'),
  containerLog: join(directory, 'managed-container.log'),
  serviceLog: (service: string) => join(directory, `managed-${service}.log`),
});

export type WorkspaceFiles = ReturnType<typeof workspaceFilesIn>;

/** The worktree's managed files, from one look at its Git folder. Refuses a folder that isn't a worktree. */
export const workspaceFiles = async (workspace: string) =>
  workspaceFilesIn(await gitDir(workspace));
