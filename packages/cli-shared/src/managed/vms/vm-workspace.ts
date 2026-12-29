import { readFile, realpath } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';

import { visorCommand } from '@visor/cli-shared/cli/visor-command';
import { writeJsonFile } from '@visor/cli-shared/json-file';
import {
  createVm,
  findVm,
  forwardPorts,
  listVms,
  pipeToVm,
  releasePorts,
  removeVm,
  requireSharedVm,
  stopVm,
  vmExec,
  vmTerminal,
  warn,
} from '@visor/cli-shared/vms/devvm';
import type { DevvmRun } from '@visor/cli-shared/vms/devvm';
import type { ManagedRequest } from '@visor/shared/cli/managed-protocol';
import {
  LOCKED_HINT,
  restoreProjectHooks,
  skipProjectHooks,
} from '@visor/shared/git/project-hooks.node';
import { worktreeRecord } from '@visor/shared/git/worktree-record.node';
import { contains } from '@visor/shared/profile/paths.node';
import { vmsSharing } from '@visor/shared/vms/vm-holds';
import { VmFolderSchema, VmRequests } from '@visor/shared/vms/vm-protocol';
import type { VmRequest, VmSetupStep } from '@visor/shared/vms/vm-protocol';
import { execa } from 'execa';
import * as z from 'zod/mini';

import { exists } from '../files';
import { findGitDir, gitDir } from '../git-dir';
import { getPackageManagerLockfile } from '../plan';
import { ManagedError } from '../provider';
import type { Launch, ManagedProvider, VmPlan, VmPorts } from '../provider';
import { removeCopyRoutes } from '../proxy/proxy';
import { redact } from '../redact/redact';
import { workspaceFiles } from '../workspace-files';
import { installPackages } from '../workspaces/install';
import { commonDir, copyOf, INSIDE_VM } from './inside-vm';
import { giveRegistryLogins, registryLoginsOf } from './registry-logins';

type Planned = Pick<ManagedProvider, 'vm'>;

const VmFileSchema = z.extend(VmFolderSchema, {
  made: z.optional(z.boolean()),
  initialized: z.optional(z.boolean()),
  marked: z.optional(z.boolean()),
  unfinished: z.optional(z.object({ clone: z.boolean() })),
});

const readVmFile = async (workspace: string) => {
  const { vm } = await workspaceFiles(workspace);

  return (await exists(vm))
    ? VmFileSchema.parse(JSON.parse(await readFile(vm, 'utf8')))
    : undefined;
};

const saveVmFile = async (workspace: string, saved: z.infer<typeof VmFileSchema>) =>
  writeJsonFile((await workspaceFiles(workspace)).vm, saved);

export const vmFolderOf = async (workspace: string) => (await readVmFile(workspace))?.folder;

export const expectOwnVm = async (workspace: string) =>
  saveVmFile(workspace, { folder: await realpath(workspace), unfinished: { clone: true } });

export const ownVmOf = async (workspace: string) => {
  const folder = await vmFolderOf(workspace);

  return folder === (await realpath(workspace)) ? folder : undefined;
};

export const vmStateOf = async (workspace: string) => {
  const saved = await readVmFile(workspace);

  return {
    ownVm: (await ownVmOf(workspace)) !== undefined,
    unfinished: saved?.unfinished !== undefined,
  };
};

const madeForWorktree = async (workspace: string) =>
  (await ownVmOf(workspace)) !== undefined &&
  (await readVmFile(workspace))?.made === true &&
  (await gitDir(workspace)) !== (await commonDir(workspace));

// oxlint-disable-next-line visor/comments -- devvm keeps the home folder and /var/lib/devvm/carried when it makes a VM again, and gives it a new disk for the rest
const SETUP_MARK = '/var/lib/visor-setup';

const LOOK_FOR_MARK = '[ -d "$1" ] && echo there || echo gone';

const askVm = async (folder: string, argv: string[]) => {
  const { stdout, output, exitCode } = await vmExec(folder, folder, argv, { capture: true });

  if (exitCode === 0) return stdout.trim().split('\n').at(-1);

  throw new ManagedError(
    `Couldn't check whether the VM of ${folder} still has its data, so nothing changed: ${redact(output).trim().slice(-500)}\nRun devvm in that folder to see why, then try again. If the VM can't be saved, delete it and prepare the worktree again, which sets up its data afresh.`,
  );
};

const setupIn = async (workspace: string) => {
  const saved = await readVmFile(workspace);

  return saved?.initialized && (await ownVmOf(workspace)) ? saved : undefined;
};

export const markSetup = async (workspace: string) => {
  const saved = await setupIn(workspace);

  if (!saved || saved.marked) return;

  await askVm(saved.folder, ['sudo', '-n', 'mkdir', '-p', SETUP_MARK]);
  await saveVmFile(workspace, { ...saved, marked: true });
};

export const forgetLostSetup = async (workspace: string) => {
  const saved = await setupIn(workspace);

  if (!saved?.marked) return;

  const look = ['sh', '-c', LOOK_FOR_MARK, 'look', SETUP_MARK];

  if ((await askVm(saved.folder, look)) !== 'gone') return;

  await saveVmFile(workspace, {
    ...saved,
    initialized: false,
    marked: false,
    unfinished: saved.unfinished ?? { clone: false },
  });
};

export const vmPlanOf = async (provider: Planned, workspace: string) =>
  provider.vm && ((await copyOf(workspace)) || (await ownVmOf(workspace)))
    ? provider.vm(workspace)
    : undefined;

const withEnvironment = (env: Record<string, string> | undefined, argv: string[]) =>
  env ? ['env', ...Object.entries(env).map(([name, value]) => `${name}=${value}`), ...argv] : argv;

const planned = async (provider: Planned, workspace: string, argv: string[]) => {
  const folder = await vmFolderOf(workspace);

  if (!folder) throw new ManagedError(`${workspace} doesn't run in a VM.`);

  const plan = await vmPlanOf(provider, workspace);

  return { folder, command: withEnvironment(plan?.env, argv) };
};

export const worktreeExec = async (
  provider: Planned,
  workspace: string,
  cwd: string,
  argv: string[],
  options: Parameters<typeof vmExec>[3] = {},
) => {
  const { folder, command } = await planned(provider, workspace, argv);

  return vmExec(folder, cwd, command, options);
};

const NO_GIT =
  "This is the worktree's VM. Git doesn't work in here, so use it in a shell on your computer.";

const OPEN_SHELL = 'git rev-parse --git-dir >/dev/null 2>&1 || echo "$1"; exec "$SHELL" -l';

const LOGIN_SHELL = ['sh', '-c', OPEN_SHELL, 'shell', NO_GIT];

export const worktreeShell = async (provider: Planned, workspace: string) => {
  const { folder, command } = await planned(provider, workspace, LOGIN_SHELL);

  return vmTerminal(folder, workspace, command);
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
  const { output, exitCode } = (await copyOf(workspace))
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

export type OnStep = (step: VmSetupStep) => void;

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

const gitIn = (workspace: string) => async (args: string[]) =>
  (await execa('git', args, { cwd: workspace })).stdout;

const skipHooks = (workspace: string) =>
  skipProjectHooks(gitIn(workspace)).catch((error: unknown) => {
    throw new ManagedError(
      `Couldn't turn off the project's Git hooks in ${workspace}, which code in its VM could change. ${LOCKED_HINT}\n${String(error)}`,
    );
  });

const restoreUnshared = async (folder: string, run?: DevvmRun) => {
  try {
    const real = await realpath(folder);

    if (vmsSharing(await listVms(run, { folders: [real] }), real).length) return;

    await restoreProjectHooks(gitIn(folder));
  } catch (error) {
    warn(`Couldn't turn the project's Git hooks in ${folder} back on: ${String(error)}`);
  }
};

export const createVmOf = async (request: VmRequest<'create'>, run?: DevvmRun) => {
  const { folder, clone } = request;

  if (clone || !(await worktreeRecord(folder))) return createVm(request, {}, run);

  await skipHooks(folder);

  try {
    return await createVm(request, {}, run);
  } finally {
    await restoreUnshared(folder, run);
  }
};

type Preparing = { vm?: string; clone?: boolean; onStep?: OnStep };

const makeOwnVm = async (
  workspace: string,
  request: { folder: string; clone: boolean },
  plan: ReturnType<NonNullable<Planned['vm']>> | undefined,
) =>
  createVm(VmRequests.create.parse(request), {
    layers: plan?.layers,
    layer: plan?.layer,
    memory: plan?.memory,
    hosts: [...(await playwrightHosts(workspace)), ...(plan?.hosts ?? [])],
  });

// oxlint-disable-next-line visor/comments -- the VM runs Linux, and native packages differ from macOS ones
// Packages install inside the VM, since native ones built for this machine won't run there.
export const prepareVm = async (
  provider: Planned,
  workspace: string,
  { vm: chosen, clone: asked, onStep = () => {} }: Preparing = {},
) => {
  const own = await realpath(workspace);
  const saved = await readVmFile(workspace);
  const plan = provider.vm?.(workspace);
  const folder = plan ? own : await inside(workspace, own, chosen ?? saved?.folder ?? own);

  const vm = await findVm(folder);
  const clone = asked ?? vm?.clone ?? saved?.unfinished?.clone ?? false;
  const kept = vm && saved?.folder === folder ? saved : undefined;
  const made = kept?.made || (!vm && folder === own) || undefined;

  if (!clone) await skipHooks(workspace);

  if (kept) await markSetup(workspace);
  else await saveVmFile(workspace, { folder, made, unfinished: { clone } });

  if (folder === own) await makeOwnVm(workspace, { folder, clone }, plan);

  if (kept) await forgetLostSetup(workspace);

  if (clone) await copyIn(own, plan?.setupFiles ?? []);

  onStep('packages');

  const refused = await giveRegistryLogins(folder, await registryLoginsOf(workspace), {
    renews: vm !== undefined && !vm.clone,
  });

  const installed = await installPackages(workspace, async (command, args) => {
    // oxlint-disable-next-line visor/comments -- devvm gives placeholders to login shells only
    const { output, exitCode } = await worktreeExec(
      provider,
      workspace,
      workspace,
      ['bash', '-lc', 'exec "$@"', 'install', command, ...args],
      { capture: true },
    );

    return { output: [redact(output), ...refused].join('\n'), exitCode };
  });

  const now = (await readVmFile(workspace)) ?? { folder };

  if (plan && !now.initialized) {
    await initialize(provider, workspace, plan, onStep);
    await saveVmFile(workspace, { ...now, initialized: true });
    await markSetup(workspace);
  }

  if (clone) await handOver(provider, workspace);

  await saveVmFile(workspace, {
    ...(await readVmFile(workspace)),
    folder,
    unfinished: undefined,
  });

  return { installed, shared: folder === own ? undefined : folder };
};

export const finishVm = async (provider: Planned, workspace: string) => {
  await forgetLostSetup(workspace);

  if ((await readVmFile(workspace))?.unfinished) await prepareVm(provider, workspace);
};

export const openPorts = async (workspace: string, ports: number[]) => {
  const folder = await vmFolderOf(workspace);

  if (folder && ports.length) await forwardPorts(folder, ports.map(String));
};

// oxlint-disable-next-line visor/comments -- devvm gives no other VM a port that a running VM lists
/** Takes ports that nothing serves on any more out of a worktree's VM. */
export const closePorts = async (workspace: string, ports: number[]) => {
  const folder = await vmFolderOf(workspace);

  if (folder && ports.length) await releasePorts(folder, ports.map(String));
};

export const vmLaunch = (launch: Launch, port: number, workspace: string): Launch => {
  const request: ManagedRequest<'exec'> = {
    workspace,
    cwd: relative(workspace, launch.cwd ?? workspace),
    argv: withEnvironment({ ...launch.env, PORT: String(port) }, [launch.command, ...launch.args]),
    detached: true,
  };

  const [command = '', ...args] = visorCommand();

  return {
    service: launch.service,
    command,
    args: [...args, 'managed', 'exec', JSON.stringify(request)],
  };
};

export const stopPlannedVm = async (provider: Planned, workspace: string) => {
  if (provider.vm && (await ownVmOf(workspace))) await stopVm(workspace);
};

export const removeVmOf = async (folder: string, run?: DevvmRun) => {
  const repository = await findGitDir(folder);
  const savesHistory = !repository || !(await madeForWorktree(folder));
  const removed = await removeVm(folder, { savesHistory }, run);

  await removeCopyRoutes(folder);

  if (repository) await restoreUnshared(folder, run);

  return removed;
};

export const removeOwnVm = async (workspace: string) => {
  const folder = await ownVmOf(workspace);

  if (folder) await removeVmOf(folder);
  else if (await vmFolderOf(workspace)) await restoreUnshared(workspace);
};
