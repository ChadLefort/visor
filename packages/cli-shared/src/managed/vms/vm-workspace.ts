import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { visorCommand } from '@visor/cli-shared/cli/visor-command';
import { writeJsonFile } from '@visor/cli-shared/json-file';
import { createVm, forwardPort, removeVm, vmExec } from '@visor/cli-shared/vms/devvm';
import { contains } from '@visor/shared/profile/paths.node';
import { z } from 'zod';

import { exists } from '../files';
import { getInstallCommand, getPackageManagerLockfile } from '../plan';
import { ManagedError } from '../provider';
import type { Launch } from '../provider';
import { workspaceFiles } from '../workspace-files';

const VmStateSchema = z.object({ folder: z.string() });

const stateFile = async (workspace: string) =>
  join((await workspaceFiles(workspace)).directory, 'managed-vm.json');

export const vmFolderOf = async (workspace: string) => {
  const path = await stateFile(workspace);

  return (await exists(path))
    ? VmStateSchema.parse(JSON.parse(await readFile(path, 'utf8'))).folder
    : undefined;
};

const install = async (folder: string, workspace: string) => {
  if (!(await exists(join(workspace, 'package.json')))) return undefined;

  const lockfile = getPackageManagerLockfile(workspace);

  if (!lockfile || lockfile.startsWith('..')) return undefined;

  const { command, args } = getInstallCommand(workspace, { frozen: true });

  await vmExec(folder, workspace, [command, ...args], { capture: true });

  return `${command} ${args.join(' ')} in the VM`;
};

// oxlint-disable-next-line visor/comments -- the VM runs Linux, and native packages differ from macOS ones
// Packages install inside the VM, since native ones built for this machine won't run there.
export const prepareVm = async (workspace: string, chosen?: string) => {
  const folder = chosen ?? workspace;

  if (!contains(folder, workspace)) {
    throw new ManagedError(`${workspace} isn't inside ${folder}, so that VM can't see it.`);
  }

  await createVm(folder, { network: 'allowlist', clone: false });
  writeJsonFile(await stateFile(workspace), { folder });

  return install(folder, workspace);
};

export const vmLaunch = async (folder: string, launch: Launch, port: number, cwd: string) => {
  await forwardPort(folder, port);

  const env = Object.entries({ ...launch.env, PORT: String(port) }).map(
    ([name, value]) => `${name}=${value}`,
  );

  const request = {
    folder,
    cwd,
    argv: ['env', ...env, launch.command, ...launch.args],
    detached: true,
  };

  const [command = '', ...args] = visorCommand();

  return { command, args: [...args, 'vm', 'exec', JSON.stringify(request)] };
};

export const removeOwnVm = async (workspace: string) => {
  const folder = await vmFolderOf(workspace);

  if (folder === workspace) await removeVm(folder);
};
