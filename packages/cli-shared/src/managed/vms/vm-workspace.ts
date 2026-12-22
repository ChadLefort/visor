import { randomUUID } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { visorCommand } from '@visor/cli-shared/cli/visor-command';
import { writeJsonFile } from '@visor/cli-shared/json-file';
import {
  createVm,
  forwardPorts,
  pipeToVm,
  removeVm,
  requireSharedVm,
  requireVm,
  stopVm,
  vmExec,
} from '@visor/cli-shared/vms/devvm';
import { contains } from '@visor/shared/profile/paths.node';
import { VmFolderSchema, VmRequests } from '@visor/shared/vms/vm-protocol';
import type { VmRequest, VmSetupStep } from '@visor/shared/vms/vm-protocol';
import { execa } from 'execa';
import * as z from 'zod/mini';

import {
  CREDENTIALS_FILE,
  GITHUB_PACKAGES,
  installCredentials,
  loginHosts,
  redact,
  runContainer,
  withCredentials,
} from '../containers/run';
import { exists } from '../files';
import { getPackageManagerLockfile } from '../plan';
import { ManagedError } from '../provider';
import type { Launch, ManagedProvider, VmPlan, VmPorts } from '../provider';
import { workspaceFiles } from '../workspace-files';
import { installPackages } from '../workspaces/install';
import { withRegistryLogins } from './registry-logins';

type Planned = Pick<ManagedProvider, 'vm'>;

const VmFileSchema = z.extend(VmFolderSchema, { initialized: z.optional(z.boolean()) });

const readVmFile = async (workspace: string) => {
  const { vm } = await workspaceFiles(workspace);

  return (await exists(vm))
    ? VmFileSchema.parse(JSON.parse(await readFile(vm, 'utf8')))
    : undefined;
};

const saveVmFile = async (workspace: string, saved: z.infer<typeof VmFileSchema>) =>
  writeJsonFile((await workspaceFiles(workspace)).vm, saved);

export const vmFolderOf = async (workspace: string) => (await readVmFile(workspace))?.folder;

const ownVmOf = async (workspace: string) => {
  const folder = await vmFolderOf(workspace);

  return folder === (await realpath(workspace)) ? folder : undefined;
};

const INSIDE_VM = 'managed-inside-vm';

const insideVm = async (workspace: string) => {
  const args = ['rev-parse', '--path-format=absolute', '--git-common-dir'];
  const { stdout } = await execa('git', args, { cwd: workspace });

  return exists(join(stdout.trim(), INSIDE_VM));
};

export const vmPlanOf = async (provider: Planned, workspace: string) =>
  provider.vm && ((await insideVm(workspace)) || (await ownVmOf(workspace)))
    ? provider.vm(workspace)
    : undefined;

const withEnvironment = (env: Record<string, string> | undefined, argv: string[]) =>
  env ? ['env', ...Object.entries(env).map(([name, value]) => `${name}=${value}`), ...argv] : argv;

export const worktreeExec = async (
  provider: Planned,
  workspace: string,
  cwd: string,
  argv: string[],
  options: Parameters<typeof vmExec>[3] = {},
) => {
  const folder = await vmFolderOf(workspace);

  if (!folder) throw new ManagedError(`${workspace} doesn't run in a VM.`);

  const plan = await vmPlanOf(provider, workspace);

  return vmExec(folder, cwd, withEnvironment(plan?.env, argv), options);
};

const runHere = async (provider: Planned, workspace: string, argv: string[]) => {
  const [command = '', ...args] = withEnvironment(provider.vm?.(workspace).env, argv);

  const { all, exitCode } = await execa(command, args, {
    cwd: workspace,
    stdin: 'ignore',
    all: true,
    reject: false,
  });

  return { output: all, exitCode };
};

const step = async (
  provider: Planned,
  workspace: string,
  { argv, doing }: { argv: string[]; doing: string },
) => {
  const { output, exitCode } = (await insideVm(workspace))
    ? await runHere(provider, workspace, argv)
    : await worktreeExec(provider, workspace, workspace, argv, { capture: true });

  if (exitCode !== 0) {
    throw new ManagedError(`${doing} in the VM failed:\n${redact(output).trim().slice(-2000)}`);
  }
};

const startSupport = (provider: Planned, workspace: string, plan: VmPlan, ports: VmPorts) =>
  step(provider, workspace, {
    argv: plan.support(ports),
    doing: 'Starting its databases and emulators',
  });

export const serveSupport = async (
  provider: Planned,
  workspace: string,
  plan: VmPlan,
  ports: VmPorts,
) => {
  if (!(await insideVm(workspace))) await forwardPorts(workspace, Object.values(ports));

  await startSupport(provider, workspace, plan, ports);

  if (plan.refresh) {
    await step(provider, workspace, { argv: plan.refresh, doing: 'Refreshing its data' });
  }
};

const restore = async (
  workspace: string,
  { dump, env, load, source }: NonNullable<VmPlan['restore']>,
) =>
  pipeToVm(workspace, { argv: dump, env }, load).catch((error: unknown) => {
    throw new ManagedError(
      `Couldn't copy ${source} into the VM. Make sure it's running, then prepare again.\n${redact(String(error), Object.values(env)).slice(0, 1000)}`,
    );
  });

type OnStep = (step: VmSetupStep) => void;

const initialize = async (provider: Planned, workspace: string, plan: VmPlan, onStep: OnStep) => {
  onStep('services');
  await startSupport(provider, workspace, plan, {});
  onStep('data');

  if (plan.restore) await restore(workspace, plan.restore);

  await step(provider, workspace, { argv: plan.initialize, doing: 'Setting up its data' });
};

const PLAYWRIGHT_HOSTS = ['cdn.playwright.dev', 'playwright.download.prss.microsoft.com'];

const playwrightHosts = async (workspace: string) => {
  const lockfile = getPackageManagerLockfile(workspace);
  const text = lockfile ? await readFile(join(workspace, lockfile), 'utf8').catch(() => '') : '';

  return text.includes('playwright-core') ? PLAYWRIGHT_HOSTS : [];
};

const inside = async (workspace: string, own: string, asked: string) => {
  const folder = asked === own ? own : (await requireSharedVm(asked)).folder;

  if (!contains(folder, own)) {
    throw new ManagedError(`${workspace} isn't inside ${folder}, so that VM can't see it.`);
  }

  return folder;
};

// oxlint-disable-next-line visor/comments -- devvm's clone has only what Git tracks
// The files the plan names that Git doesn't track go in beside the clone.
const copyIn = async (workspace: string, files: string[]) => {
  const found: string[] = [];

  for (const file of files) if (await exists(join(workspace, file))) found.push(file);

  if (!found.length) return;

  await pipeToVm(
    workspace,
    {
      argv: ['tar', '--no-xattrs', '-C', workspace, '-cf', '-', '--', ...found],
      env: { COPYFILE_DISABLE: '1' },
    },
    ['tar', '-C', workspace, '-xf', '-'],
  );
};

const HAND_OVER = `dir=$(git rev-parse --absolute-git-dir)
printf %s "$1" > "$dir/$2"
: > "$dir/$3"`;

const handOver = async (provider: Planned, workspace: string) => {
  const { routing } = await workspaceFiles(workspace);
  const names = [basename(routing), INSIDE_VM];

  await step(provider, workspace, {
    argv: ['sh', '-ec', HAND_OVER, 'hand-over', await readFile(routing, 'utf8'), ...names],
    doing: 'Handing the project over',
  });
};

type Preparing = { vm?: string; clone?: boolean; onStep?: OnStep };

// oxlint-disable-next-line visor/comments -- the VM runs Linux, and native packages differ from macOS ones
// Packages install inside the VM, since native ones built for this machine won't run there.
export const prepareVm = async (
  provider: Planned,
  workspace: string,
  { vm: chosen, clone = false, onStep = () => {} }: Preparing = {},
) => {
  const own = await realpath(workspace);
  const saved = await readVmFile(workspace);
  const plan = provider.vm?.(workspace);
  const folder = plan ? own : await inside(workspace, own, chosen ?? saved?.folder ?? own);
  const credentials = await installCredentials(runContainer, workspace);

  const kept = await requireVm(folder).then(
    () => saved?.folder === folder,
    () => false,
  );

  const initialized = kept && saved?.initialized;

  await saveVmFile(workspace, { folder, ...(initialized ? { initialized } : {}) });

  if (folder === own) {
    await createVm(VmRequests.create.parse({ folder, clone }), {
      layers: plan?.layers,
      layer: plan?.layer,
      memory: plan?.memory,
      hosts: [
        ...loginHosts(credentials),
        ...(await playwrightHosts(workspace)),
        ...(plan?.hosts ?? []),
      ],
    });
  }

  if (clone) await copyIn(own, plan?.setupFiles ?? []);

  onStep('packages');

  const installed = await installPackages(workspace, async (command, args) => {
    const file = `${CREDENTIALS_FILE}-${randomUUID()}`;

    const { output, exitCode } = await withRegistryLogins(
      { folder, workspace: own, tokenHost: GITHUB_PACKAGES },
      credentials,
      (input) =>
        worktreeExec(provider, workspace, workspace, withCredentials([command, ...args], file), {
          capture: true,
          input,
          cleanup: file,
        }),
    );

    return { output: redact(output), exitCode };
  });

  if (plan && !initialized) {
    await initialize(provider, workspace, plan, onStep);
    await saveVmFile(workspace, { folder, initialized: true });
  }

  if (clone) await handOver(provider, workspace);

  return { installed, shared: folder === own ? undefined : folder };
};

export const vmLaunch = async (
  folder: string,
  launch: Launch,
  port: number,
  workspace: string,
): Promise<Launch> => {
  await forwardPorts(folder, [port]);

  const request: VmRequest<'exec'> = {
    folder,
    cwd: launch.cwd ?? workspace,
    argv: withEnvironment({ ...launch.env, PORT: String(port) }, [launch.command, ...launch.args]),
    detached: true,
  };

  const [command = '', ...args] = visorCommand();

  return {
    service: launch.service,
    command,
    args: [...args, 'vm', 'exec', JSON.stringify(request)],
  };
};

export const stopPlannedVm = async (provider: Planned, workspace: string) => {
  if (provider.vm && (await ownVmOf(workspace))) await stopVm(workspace);
};

export const removeOwnVm = async (workspace: string) => {
  const folder = await ownVmOf(workspace);

  if (folder) await removeVm(folder);
};
