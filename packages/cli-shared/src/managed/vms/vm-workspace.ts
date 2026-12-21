import { readFile, realpath } from 'node:fs/promises';

import { visorCommand } from '@visor/cli-shared/cli/visor-command';
import { writeJsonFile } from '@visor/cli-shared/json-file';
import { createVm, forwardPort, removeVm, requireVm, vmExec } from '@visor/cli-shared/vms/devvm';
import { contains } from '@visor/shared/profile/paths.node';
import { VmFolderSchema, VmRequests } from '@visor/shared/vms/vm-protocol';
import type { VmRequest } from '@visor/shared/vms/vm-protocol';

import { exists } from '../files';
import { ManagedError } from '../provider';
import type { Launch } from '../provider';
import { workspaceFiles } from '../workspace-files';
import { installPackages } from '../workspaces/install';

export const vmFolderOf = async (workspace: string) => {
  const { vm } = await workspaceFiles(workspace);

  return (await exists(vm))
    ? VmFolderSchema.parse(JSON.parse(await readFile(vm, 'utf8'))).folder
    : undefined;
};

// oxlint-disable-next-line visor/comments -- the VM runs Linux, and native packages differ from macOS ones
// Packages install inside the VM, since native ones built for this machine won't run there.
export const prepareVm = async (workspace: string, chosen?: string) => {
  const own = await realpath(workspace);
  const asked = chosen ?? (await vmFolderOf(workspace)) ?? own;
  const folder = asked === own ? own : (await requireVm(asked)).folder;

  if (!contains(folder, own)) {
    throw new ManagedError(`${workspace} isn't inside ${folder}, so that VM can't see it.`);
  }

  writeJsonFile((await workspaceFiles(workspace)).vm, { folder });

  if (folder === own) await createVm(VmRequests.create.parse({ folder }));

  return installPackages(workspace, (command, args) =>
    vmExec(folder, workspace, [command, ...args], { capture: true }),
  );
};

export const vmLaunch = async (
  folder: string,
  launch: Launch,
  port: number,
  workspace: string,
): Promise<Launch> => {
  await forwardPort(folder, port);

  const env = Object.entries({ ...launch.env, PORT: String(port) }).map(
    ([name, value]) => `${name}=${value}`,
  );

  const request: VmRequest<'exec'> = {
    folder,
    cwd: launch.cwd ?? workspace,
    argv: ['env', ...env, launch.command, ...launch.args],
    detached: true,
  };

  const [command = '', ...args] = visorCommand();

  return {
    service: launch.service,
    command,
    args: [...args, 'vm', 'exec', JSON.stringify(request)],
  };
};

export const removeOwnVm = async (workspace: string) => {
  const folder = await vmFolderOf(workspace);

  if (folder === (await realpath(workspace))) await removeVm(folder);
};
