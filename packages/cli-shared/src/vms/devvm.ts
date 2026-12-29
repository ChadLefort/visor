import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { OBJECT_ID } from '@visor/shared/git/commit-ids';
import { WITHOUT_HOOKS } from '@visor/shared/git/project-hooks.node';
import type { PortRange } from '@visor/shared/network';
import { contains } from '@visor/shared/profile/paths.node';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { devvmSshConfig } from '@visor/shared/vms/ssh-config.node';
import { DEVVM_MISSING, UNREADABLE_VM, VmSchema } from '@visor/shared/vms/vm-protocol';
import type { Vm, VmDesktop, VmHostPort, VmRequest } from '@visor/shared/vms/vm-protocol';
import { execa } from 'execa';
import * as z from 'zod/mini';

import { redact } from '../managed/redact/redact';
import { forwardSignals, SUPERVISE } from '../supervise/supervise';
import type { SuperviseOptions } from '../supervise/supervise';

export class VmError extends Error {
  override name = 'VmError';
}

export type DevvmRun = (
  command: 'devvm' | 'ssh',
  args: string[],
  options?: SuperviseOptions & { cwd?: string; tty?: boolean },
) => Promise<{ stdout: string; output: string; exitCode: number }>;

const MISSING = {
  devvm: DEVVM_MISSING,
  ssh: "ssh isn't installed.",
};

export const hasDevvm = () => Bun.which('devvm') !== null;

const executable = (command: keyof typeof MISSING) => {
  const found = Bun.which(command);

  if (!found) throw new VmError(MISSING[command]);

  return found;
};

const runDevvm: DevvmRun = async (command, args, options = {}) => {
  const child = execa(executable(command), args, {
    cwd: options.cwd,
    // oxlint-disable-next-line visor/comments -- devvm opens a shell that reads stdin after it makes a VM
    // devvm opens a shell after it makes a VM, which reads commands from stdin, so it gets none.
    ...(options.input === undefined || options.heartbeat
      ? { stdin: options.tty ? 'inherit' : options.heartbeat ? 'pipe' : 'ignore' }
      : { input: options.input }),
    stdout: options.stream ? 'inherit' : 'pipe',
    stderr: options.stream ? 'inherit' : 'pipe',
    all: true,
    reject: false,
  });

  const detach = forwardSignals(child, options);

  try {
    const { stdout, all, exitCode } = await child;

    return { stdout: stdout ?? '', output: all ?? '', exitCode: exitCode ?? 2 };
  } finally {
    detach();
  }
};

const SAID = 'devvm: ';

// oxlint-disable-next-line visor/comments -- devvm starts each error and warning with its name, between progress lines
// A message with a page in devvm's docs is followed by a line with only its address.
const messagesIn = (output: string) =>
  output
    .split('\n')
    .flatMap((line) => (line.startsWith(SAID) ? [line.slice(SAID.length)] : []))
    .filter((line) => !line.startsWith('https://'));

const messageIn = (output: string) => messagesIn(output).join(' ') || output.trim().slice(-500);

export const warn = (warning: string) => process.stderr.write(`devvm: ${redact(warning)}\n`);

export const tellingWarnings =
  (tell: (warning: string) => unknown, run: DevvmRun = runDevvm): DevvmRun =>
  async (command, args, options) => {
    const ran = await run(command, args, options);

    if (command === 'devvm' && ran.exitCode === 0) {
      for (const warning of messagesIn(ran.output)) tell(redact(warning));
    }

    return ran;
  };

const runWhole = async (args: string[], run: DevvmRun, cwd?: string, input?: string) => {
  const { stdout, output, exitCode } = await run('devvm', args, { cwd, input });

  if (exitCode !== 0) {
    throw new VmError(`devvm failed: ${redact(messageIn(output), input ? [input.trim()] : [])}`);
  }

  return { stdout, output };
};

const devvm = async (...asked: Parameters<typeof runWhole>) => (await runWhole(...asked)).stdout;

const OLDEST = '0.2.2';

const requireVersion = async (run: DevvmRun) => {
  const [version] = /\d+\.\d+\.\d+/.exec(await devvm(['--version'], run)) ?? [];

  if (version && Bun.semver.order(version, OLDEST) < 0) {
    throw new VmError(
      `Visor needs devvm ${OLDEST} or newer, and this computer has ${version}. Run devvm upgrade to update it.`,
    );
  }
};

const DevvmListSchema = z.object({
  vms: z.array(
    z.object({
      name: z.string(),
      folder: z.string(),
      folder_state: z.optional(z.string()),
      status: z.string(),
      git: z.optional(z.string()),
      net: z.optional(z.string()),
      image: z.optional(z.string()),
    }),
  ),
});

// oxlint-disable-next-line visor/comments -- devvm warns of a state file it can't read, vms/<hash>/vm.json, and says nothing of a VM it didn't finish making
const unreadableWarning = (name: string, output: string) => {
  const file = `/${name.slice(name.lastIndexOf('-') + 1)}/vm.json`;

  return messagesIn(output).find((message) => message.includes(file));
};

const realFolder = (folder: string) => realpath(folder).catch(() => folder);

export type ListOptions = {
  whole?: boolean;
  folders?: readonly string[];
  anyVersion?: boolean;
};

export const listVms = async (
  run: DevvmRun = runDevvm,
  { whole = false, folders = [], anyVersion = false }: ListOptions = {},
): Promise<Vm[]> => {
  if (!anyVersion) await requireVersion(run);

  const { stdout, output } = await runWhole(['ls', '--json'], run);
  const { vms } = DevvmListSchema.parse(JSON.parse(stdout));

  // oxlint-disable-next-line visor/comments -- devvm lists a VM it didn't finish making, or whose state it can't read, with its name and status alone
  // Without its folder, nothing in Visor can use such a VM.
  const lost = vms.filter(({ folder }) => folder === '');

  const asked = await Promise.all(folders.map(realFolder));
  const unlisted = asked.find((folder) => !vms.some((vm) => vm.folder === folder));

  for (const { name } of unlisted === undefined ? [] : lost) {
    const warning = unreadableWarning(name, output);

    if (warning) {
      throw new VmError(
        `${UNREADABLE_VM} ${name}, which could be the VM of ${unlisted}, so Visor leaves it alone. ${redact(warning)}`,
      );
    }
  }

  return vms
    .filter(({ folder }) => whole || folder !== '')
    .map((vm) =>
      VmSchema.parse({
        name: vm.name,
        folder: vm.folder,
        running: vm.status === 'Running',
        clone: vm.git === 'clone',
        network: vm.net ?? '',
        image: vm.image ?? '',
        desktop: (vm.image ?? '').split('+').includes('desktop'),
        ...(['gone', 'not_connected'].includes(vm.folder_state ?? '') ? { missing: true } : {}),
      }),
    );
};

// oxlint-disable-next-line visor/comments -- devvm records real paths
// devvm records a folder's real path, so /tmp on macOS is /private/tmp.
export const findVm = async (folder: string, run: DevvmRun = runDevvm) => {
  const real = await realFolder(folder);

  return (await listVms(run, { folders: [real] })).find((vm) => vm.folder === real);
};

export const requireVm = async (folder: string, run: DevvmRun = runDevvm) => {
  const vm = await findVm(folder, run);

  if (!vm) throw new VmError(`No VM belongs to ${folder}. Make one first.`);

  return vm;
};

export const requireSharedVm = async (folder: string, run: DevvmRun = runDevvm) => {
  const vm = await requireVm(folder, run);

  if (vm.clone) {
    throw new VmError(
      `The VM for ${folder} has its own copy of the code, so it can't work on the files here. Pick another VM.`,
    );
  }

  return vm;
};

// oxlint-disable-next-line visor/comments -- devvm 0.2.1 can't copy a repo that has this setting on without its file
// Git allows the setting without the file, and reads an empty one the same way.
const addWorktreeConfig = async (folder: string) => {
  const git = (...args: string[]) => execa('git', args, { cwd: folder, reject: false });

  const setting = await git(
    'config',
    '--local',
    '--type=bool',
    '--get',
    'extensions.worktreeConfig',
  );

  if (setting.stdout !== 'true') return;

  const { stdout } = await git('rev-parse', '--git-path', 'config.worktree');

  await writeFile(resolve(folder, stdout), '', { flag: 'a' });
};

const inFolder = async (folder: string, args: string[], run: DevvmRun) => {
  const vm = await requireVm(folder, run);

  return devvm([...args, '--no-input'], run, vm.folder);
};

// oxlint-disable-next-line visor/comments -- devvm finds a VM by its folder's path even when the folder is gone
/** Names the VM by its folder's path, which works from anywhere and once that folder is gone. */
const onVm = async (command: string, folder: string, run: DevvmRun, flags: string[] = []) => {
  const vm = await requireVm(folder, run);

  return devvm([command, vm.folder, ...flags, '--no-input'], run);
};

const NO_DEVCONTAINER = '--no-devcontainer';

export type VmLayer = { name: string; script: string };

type Machine = { layers?: string[]; layer?: VmLayer; memory?: number; hosts?: string[] };

const configHome = () => process.env.XDG_CONFIG_HOME || join(homedir(), '.config');

const LayersSchema = z.object({ layers: z.optional(z.array(z.string())) });

const layersIn = async (path: string, parse: (text: string) => unknown) => {
  const text = await readFile(path, 'utf8').catch(() => undefined);

  return text === undefined ? undefined : LayersSchema.parse(parse(text)).layers;
};

// oxlint-disable-next-line visor/comments -- devvm reads config.toml before what devvm setup saved
const ownersLayers = async () =>
  (await layersIn(join(configHome(), 'devvm', 'config.toml'), Bun.TOML.parse)) ??
  (await layersIn(join(dirname(devvmSshConfig()), 'settings.json'), JSON.parse)) ??
  [];

// oxlint-disable-next-line visor/comments -- devvm builds a layer's image again when its script changes
// So a script that's already there is left alone.
const writeLayer = async ({ name, script }: VmLayer) => {
  const path = join(configHome(), 'devvm', 'layers', `${name}.sh`);

  if ((await readFile(path, 'utf8').catch(() => undefined)) === script) return;

  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, script);
};

const makeVm = async (
  { folder, clone }: VmRequest<'create'>,
  { layers = [], memory }: Machine,
  run: DevvmRun,
) => {
  const make = [
    '--here',
    '--no-input',
    '--network',
    'allowlist',
    '--ports',
    'none',
    // oxlint-disable-next-line visor/comments -- devvm's --layers replaces the owner's own layers for new VMs
    ...(layers.length
      ? ['--layers', [...new Set([...(await ownersLayers()), ...layers])].join(',')]
      : []),
    ...(memory ? ['--memory', String(memory)] : []),
    ...(clone ? ['--clone'] : []),
  ];

  // oxlint-disable-next-line visor/comments -- devvm uses a devcontainer.json only when it names a container image
  // One that builds with a Dockerfile or Compose is refused by naming this flag, and works without it.
  await devvm(make, run, folder).catch((error: unknown) => {
    if (!String(error).includes(NO_DEVCONTAINER)) throw error;

    return devvm([...make, NO_DEVCONTAINER], run, folder);
  });
};

const addLayers = async (folder: string, layers: string[], run: DevvmRun) => {
  const { image } = await requireVm(folder, run);
  const missing = layers.filter((layer) => !image.split('+').includes(layer));

  if (missing.length) await inFolder(folder, ['layer', 'add', ...missing, '--force'], run);
};

// oxlint-disable-next-line visor/comments -- what devvm says of a VM that it was stopped from making before the VM first ran
const NEVER_RAN = 'so nothing of yours is in it';

const makeAfresh = (request: VmRequest<'create'>, machine: Machine, run: DevvmRun) =>
  makeVm(request, machine, run).catch(async (error: unknown) => {
    if (!String(error).includes(NEVER_RAN)) throw error;

    await devvm(['rm', '--here', '--force', '--no-export', '--no-input'], run, request.folder);
    await makeVm(request, machine, run);
  });

export const createVm = async (
  request: VmRequest<'create'>,
  { layers: named = [], layer, memory, hosts = [] }: Machine = {},
  run: DevvmRun = runDevvm,
) => {
  const { folder, clone } = request;
  const layers = [...named, ...(layer ? [layer.name] : [])];

  await mkdir(folder, { recursive: true });

  if (clone) await addWorktreeConfig(folder);

  if (layer) await writeLayer(layer);

  const real = await realFolder(folder);
  const made = (await listVms(run)).some((vm) => vm.folder === real);

  if (!made) {
    await makeAfresh(request, { layers, memory }, run);
  } else if (clone) {
    // oxlint-disable-next-line visor/comments -- devvm copies again when run in a folder whose copy didn't finish
    // It does nothing once the copy is whole.
    await devvm(['--here', '--no-input', '--clone'], run, folder);
  } else {
    await addLayers(folder, layers, run);
  }

  if (hosts.length) await inFolder(folder, ['network', 'allow', ...hosts], run);

  return requireVm(folder, run);
};

export const startVm = async (folder: string, run: DevvmRun = runDevvm) => {
  await onVm('host', folder, run);

  return requireVm(folder, run);
};

export const stopVm = async (folder: string, run: DevvmRun = runDevvm) => {
  const vm = await findVm(folder, run);

  if (!vm?.running) return { stopped: false };

  await onVm('stop', folder, run);

  return { stopped: true };
};

export const restartVm = async (folder: string, run: DevvmRun = runDevvm) => {
  await onVm('restart', folder, run);

  return requireVm(folder, run);
};

// oxlint-disable-next-line visor/comments -- devvm update refuses a VM that has its own copy
export const rebuildVm = async (folder: string, run: DevvmRun = runDevvm) => {
  const { clone } = await requireVm(folder, run);

  if (clone) await inFolder(folder, ['tools', 'update'], run);
  else await onVm('update', folder, run, ['--force', '--no-export']);

  return requireVm(folder, run);
};

const BlocksSchema = z.object({
  blocked: z.array(
    z.object({
      last: z.string(),
      count: z.number(),
      host: z.string(),
      port: z.number(),
      allow: z.optional(z.string()),
    }),
  ),
});

const NetworkRulesSchema = z.object({
  allowlist: z.array(z.object({ rules: z.array(z.string()) })),
});

const blocksIn = async (folder: string, run: DevvmRun) => {
  const log = await inFolder(folder, ['network', 'log', '--blocked', '--json'], run);

  return BlocksSchema.parse(JSON.parse(log)).blocked;
};

// oxlint-disable-next-line visor/comments -- devvm's log keeps a block after a rule allows its host, and names no rule for one that no rule can allow
export const blockedHosts = async (folder: string, run: DevvmRun = runDevvm) => {
  const [blocks, network] = await Promise.all([
    blocksIn(folder, run),
    inFolder(folder, ['network', '--json'], run),
  ]);

  const { allowlist } = NetworkRulesSchema.parse(JSON.parse(network));
  const allowed = new Set(allowlist.flatMap(({ rules }) => rules));

  return {
    hosts: blocks.flatMap(({ allow, last, ...block }) =>
      allow === undefined || allowed.has(allow) ? [] : [{ ...block, lastAt: last }],
    ),
  };
};

export const allowHost = async (
  folder: string,
  { host, port }: VmHostPort,
  run: DevvmRun = runDevvm,
) => {
  const block = (await blocksIn(folder, run)).find(
    (each) => each.host === host && each.port === port,
  );

  if (!block?.allow) throw new VmError(`devvm has no rule to allow ${host}:${port} with.`);

  // oxlint-disable-next-line visor/comments -- devvm lists a host that a VM named `--global`, with that as its rule
  await devvm(['network', 'allow', '--here', '--no-input', '--', block.allow], run, folder);

  return { allowed: true as const };
};

const gitIn = async (folder: string, args: string[], env: Record<string, string> = {}) =>
  execa('git', args, { cwd: folder, env, reject: false });

const requireRemoteRef = async (folder: string, branch: string) => {
  const ref = `refs/remotes/origin/${branch}`;

  if (branch === 'HEAD' || (await gitIn(folder, ['check-ref-format', ref])).exitCode !== 0) {
    throw new VmError(`${branch} isn't a branch name.`);
  }

  return ref;
};

// oxlint-disable-next-line visor/comments -- git refuses a push to the branch a clone has checked out while it has changes
/**
 * Sends a branch or commit of this computer into a VM's own copy as `origin/<branch>`, whatever is
 * checked out or changed there. Starts the VM if it's stopped. No hook of the project runs here.
 */
export const sendToClone = async (
  { folder, from, branch }: VmRequest<'send'>,
  run: DevvmRun = runDevvm,
) => {
  const vm = await requireVm(folder, run);

  if (!vm.clone) throw new VmError(`The VM for ${folder} works on the files here, not on a copy.`);

  const ref = await requireRemoteRef(vm.folder, branch);
  const source = OBJECT_ID.test(from) ? from : `refs/heads/${from}`;
  const found = await gitIn(vm.folder, ['rev-parse', '--verify', '--quiet', `${source}^{commit}`]);
  const commit = found.stdout.trim();

  if (found.exitCode !== 0) throw new VmError(`${from} isn't a branch or commit of ${vm.folder}.`);

  // oxlint-disable-next-line visor/comments -- devvm lists only running VMs in its ssh config
  await devvm(['host', vm.folder, '--no-input'], run);

  const pushed = await gitIn(
    vm.folder,
    [
      ...WITHOUT_HOOKS,
      'push',
      '--force',
      '--no-verify',
      '--no-follow-tags',
      '--recurse-submodules=no',
      // oxlint-disable-next-line visor/comments -- what devvm sets its own remote for the VM to, whose name can differ
      `${vm.name}:${vm.folder}`,
      `${commit}:${ref}`,
    ],
    { GIT_SSH_COMMAND: `ssh -F ${singleQuote(devvmSshConfig())}` },
  );

  if (pushed.exitCode !== 0) {
    throw new VmError(
      `Git couldn't send ${branch} to the VM: ${redact(pushed.stderr.trim().slice(-500))}`,
    );
  }

  return { commit };
};

const SecretsSchema = z.object({
  secrets: z.array(
    z.object({
      name: z.string(),
      used_by: z.array(z.unknown()),
      env: z.optional(z.string()),
    }),
  ),
});

const secretsIn = async (run: DevvmRun) =>
  SecretsSchema.parse(JSON.parse(await devvm(['secret', '--json'], run))).secrets;

// oxlint-disable-next-line visor/comments -- devvm's limit
// A secret's name can have 40 characters.
export const shortId = (text: string) =>
  createHash('sha256').update(text).digest('hex').slice(0, 10);

const LOGIN = 'visor-login-';

const forgetUnusedLogins = async (run: DevvmRun) => {
  for (const { name, used_by } of await secretsIn(run)) {
    if (name.startsWith(LOGIN) && !used_by.length) {
      await devvm(['secret', 'rm', name, '--force', '--no-input'], run);
    }
  }
};

export type VmLogin = { host: string; variable: string; value: string };

const loginName = (variable: string) => `${LOGIN}${shortId(variable)}`;

const giveLogin = async (vm: Vm, { host, variable, value }: VmLogin, run: DevvmRun) => {
  const name = loginName(variable);
  const sentTo = ['--host', host, '--env', variable, '--method', 'GET,HEAD'];
  const set = ['secret', 'set', name, ...sentTo, '--stdin', '--no-input'];

  try {
    await devvm(set, run, undefined, `${value}\n`);
    await devvm(['secret', 'use', name, '--no-input'], run, vm.folder);

    return undefined;
  } catch (error) {
    if (error instanceof VmError) return error.message;

    throw error;
  }
};

const giveItYourself = (folder: string) =>
  `Its files can be changed from inside the VM, so Visor doesn't give it a new login by itself. If you want it to have this one, run visor vm logins ${singleQuote(JSON.stringify({ folder }))}`;

const HELD = /^(\w+)=(devvm-proxy-managed-\S+)$/gm;

// oxlint-disable-next-line visor/comments -- how devvm's secrets behave
/**
 * Lets a VM use logins for as long as it exists. Returns the placeholder each variable holds, and
 * why devvm refused the others. devvm's proxy on this computer puts the login into requests that
 * only read from its host, so the VM never holds it. devvm takes one secret for a variable, so every
 * VM shares a login, giving it again changes it for all of them, and a variable the owner's own
 * secret fills stays theirs.
 */
export const giveVmLogins = async (
  folder: string,
  logins: readonly VmLogin[],
  { renews = false }: { renews?: boolean } = {},
  run: DevvmRun = runDevvm,
) => {
  const refused = new Map<string, string>();

  if (!logins.length) return { placeholders: new Map<string, string>(), refused };

  const vm = await requireVm(folder, run);
  const saved = await secretsIn(run);

  const uses = ({ name: user }: Vm, secret: string) =>
    saved.some(({ name, used_by }) => name === secret && used_by.includes(user));

  for (const login of logins) {
    const { variable } = login;

    if (saved.some(({ name, env }) => env === variable && name !== loginName(variable))) continue;

    if (renews && !uses(vm, loginName(variable))) {
      refused.set(variable, giveItYourself(vm.folder));
      continue;
    }

    const why = await giveLogin(vm, login, run);

    if (why !== undefined) refused.set(variable, why);
  }

  const print = `printf '%s\\n' ${logins.map(({ variable }) => `"${variable}=$${variable}"`).join(' ')}`;

  // oxlint-disable-next-line visor/comments -- devvm gives placeholders to login shells only
  const { stdout } = await vmExec(folder, folder, ['bash', '-lc', print], { capture: true }, run);

  const placeholders = new Map(
    [...stdout.matchAll(HELD)].map(([, variable = '', held = '']) => [variable, held] as const),
  );

  return { placeholders, refused };
};

// oxlint-disable-next-line visor/comments -- what devvm rm does on its own
/** devvm saves the history of a VM's coding agents here first, unless that's switched off. */
export const removeVm = async (
  folder: string,
  { savesHistory = true }: { savesHistory?: boolean } = {},
  run: DevvmRun = runDevvm,
) => {
  const vm = await findVm(folder, run);

  if (!vm) return { removed: true as const };

  if (vm.clone && vm.missing) {
    throw new VmError(
      `${vm.folder} isn't there, so there's nowhere to bring this VM's work back to. Put the folder back, or run devvm rm --no-clone-check ${vm.name} in a terminal to delete the VM with its work. It asks first.`,
    );
  }

  const flags = ['--force', ...(savesHistory ? [] : ['--no-export'])];

  await onVm('rm', folder, run, flags);

  await forgetUnusedLogins(run).catch((error: unknown) => {
    warn(`Couldn't delete the registry logins that no VM uses any more: ${String(error)}`);
  });

  return { removed: true as const };
};

export const fetchClone = async (folder: string, run: DevvmRun = runDevvm): Promise<unknown> =>
  JSON.parse(await inFolder(folder, ['clone', 'fetch', '--json'], run));

const IN_FOLDER = 'cd -- "$1" && shift && exec "$@"';

// oxlint-disable-next-line visor/comments -- ssh hands its command to the VM's login shell, which may be zsh
// The VM's login shell parses what ssh sends, so every word it shouldn't read goes quoted.
const words = (command: string[], plain: number) =>
  command.map((word, index) => (index < plain ? word : singleQuote(word))).join(' ');

const sshTo = async (vm: Vm, run: DevvmRun) => {
  // oxlint-disable-next-line visor/comments -- devvm's ssh port can change at each start
  // Starting a running VM only refreshes its ssh entry, whose port can change at each start.
  await devvm(['host', vm.folder, '--no-input'], run);

  return (terminal: '-T' | '-t', remote: string) => [
    '-F',
    devvmSshConfig(),
    terminal,
    '-o',
    'LogLevel=ERROR',
    vm.name,
    '--',
    remote,
  ];
};

type ExecOptions = {
  detached?: boolean;
  capture?: boolean;
  tty?: boolean;
  input?: string;
};

const reach = async (vm: Vm, cwd: string, argv: string[], run: DevvmRun) => {
  if (!contains(vm.folder, await realpath(cwd).catch(() => cwd))) {
    throw new VmError(`${cwd} isn't inside ${vm.folder}, the folder the VM mounts.`);
  }

  return { ssh: await sshTo(vm, run), command: ['sh', '-c', IN_FOLDER, 'vm-exec', cwd, ...argv] };
};

type Reached = Awaited<ReturnType<typeof reach>>;

const onTerminal = ({ ssh, command }: Reached) => ssh('-t', words(['exec', ...command], 1));

export const vmTerminal = async (
  folder: string,
  cwd: string,
  argv: string[],
  run: DevvmRun = runDevvm,
) => ['ssh', ...onTerminal(await reach(await requireVm(folder, run), cwd, argv, run))];

export const vmExec = async (
  folder: string,
  cwd: string,
  argv: string[],
  { detached = false, capture = false, tty = false, input }: ExecOptions = {},
  run: DevvmRun = runDevvm,
) => {
  const vm = await requireVm(folder, run);
  const reached = await reach(vm, cwd, argv, run);

  // oxlint-disable-next-line visor/comments -- ssh hangs up a terminal's processes when it closes
  // With a terminal, the VM ends the command itself when the connection does.
  if (tty) return run('ssh', onTerminal(reached), { stream: true, tty });

  const { ssh, command } = reached;

  const supervised = ['exec', 'bash', '-c', SUPERVISE, 'vm-exec', ...command];

  return run('ssh', ssh('-T', words(supervised, 3)), {
    stream: !capture,
    heartbeat: true,
    detached,
    ...(input === undefined ? {} : { input }),
  });
};

export const pipeToVm = async (
  folder: string,
  { argv: [command = '', ...args], env }: { argv: string[]; env: Record<string, string> },
  load: string[],
) => {
  const vm = await requireVm(folder);
  const ssh = await sshTo(vm, runDevvm);

  await execa(command, args, {
    env,
    stdin: 'ignore',
    buffer: { stdout: false },
  }).pipe(executable('ssh'), ssh('-T', words(['exec', ...load], 1)));
};

const PortsSchema = z.object({ ports: z.string() });

const listedPorts = async (folder: string, run: DevvmRun) =>
  PortsSchema.parse(JSON.parse(await inFolder(folder, ['ports', '--json'], run))).ports.split(',');

const covers = (listed: string, asked: string) => {
  const [from = 0, to = from] = listed.split('-').map(Number);
  const [first = 0, last = first] = asked.split('-').map(Number);

  return from <= first && last <= to;
};

// oxlint-disable-next-line visor/comments -- devvm cuts the connections to a running VM when its ports change
/** Forwards ports and ranges, all in one change, and changes nothing when the VM has them. */
export const forwardPorts = async (folder: string, ports: string[], run: DevvmRun = runDevvm) => {
  const listed = await listedPorts(folder, run);

  if (listed.includes('all')) return;

  const missing = ports.filter((port) => !listed.some((range) => covers(range, port)));

  if (missing.length) await inFolder(folder, ['ports', 'add', missing.join(',')], run);
};

export const releasePorts = async (folder: string, ports: string[], run: DevvmRun = runDevvm) => {
  const listed = await listedPorts(folder, run);
  const held = ports.filter((port) => listed.includes(port));

  if (held.length) await inFolder(folder, ['ports', 'rm', held.join(',')], run);
};

export const openPortRange = async (
  folder: string,
  { min, max }: PortRange,
  run: DevvmRun = runDevvm,
) => {
  await forwardPorts(folder, [`${min}-${max}`], run);

  return { opened: true as const };
};

// oxlint-disable-next-line visor/comments -- DEVVM_MESSAGES=names makes devvm print message names and values
// With DEVVM_MESSAGES=names devvm prints this line once its relay listens on this machine.
const DESKTOP_READY = /desktop_ready address=127\.0\.0\.1:(\d+) password=([a-z2-9]+)/;

export const serveDesktop = async (
  folder: string,
  onReady: (desktop: VmDesktop) => void,
  run: DevvmRun = runDevvm,
) => {
  const vm = await requireVm(folder, run);

  if (!vm.desktop) {
    throw new VmError(
      vm.clone
        ? `${vm.name} has no desktop. In a terminal in ${vm.folder}, run devvm clone off, devvm layer add desktop and devvm clone on to make it again with one. The VM keeps only its home folder, so bring its commits back first.`
        : `${vm.name} has no desktop. Run devvm layer add desktop in ${vm.folder} to make it again with one.`,
    );
  }

  const child = execa(executable('devvm'), ['desktop', vm.folder, '--no-open', '--no-input'], {
    env: { DEVVM_MESSAGES: 'names' },
    stdin: 'ignore',
    all: true,
    buffer: false,
    reject: false,
  });

  const stop = () => child.kill('SIGTERM');

  process.stdin.on('end', stop).on('close', stop).resume();
  process.on('SIGTERM', stop).on('SIGINT', stop);

  let ready = false;
  const said: string[] = [];

  try {
    for await (const line of child.iterable({ from: 'all' })) {
      const found = ready ? null : DESKTOP_READY.exec(line);

      if (found) {
        ready = true;
        onReady({ host: '127.0.0.1', port: Number(found[1]), password: found[2] ?? '' });
      } else if (!line.includes('password=')) {
        said.push(line);
      }
    }
  } finally {
    process.off('SIGTERM', stop).off('SIGINT', stop);
    process.stdin.off('end', stop).off('close', stop).destroy();
  }

  const { exitCode } = await child;

  if (!ready) {
    throw new VmError(`devvm desktop failed: ${said.slice(-3).join(' ').slice(-500)}`);
  }

  return exitCode ?? 0;
};
