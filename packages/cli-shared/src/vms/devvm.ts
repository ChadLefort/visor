import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import type { PortRange } from '@visor/shared/network';
import { contains } from '@visor/shared/profile/paths.node';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { devvmSshConfig } from '@visor/shared/vms/ssh-config.node';
import { DEVVM_MISSING, VmSchema } from '@visor/shared/vms/vm-protocol';
import type { Vm, VmDesktop, VmRequest } from '@visor/shared/vms/vm-protocol';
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

// oxlint-disable-next-line visor/comments -- devvm starts each message with its name, between progress lines
// A message with a page in devvm's docs is followed by a line with only its address.
const messageIn = (output: string) =>
  output
    .split('\n')
    .flatMap((line) => (line.startsWith(SAID) ? [line.slice(SAID.length)] : []))
    .filter((line) => !line.startsWith('https://'))
    .join(' ') || output.trim().slice(-500);

const devvm = async (args: string[], run: DevvmRun, cwd?: string, input?: string) => {
  const { stdout, output, exitCode } = await run('devvm', args, { cwd, input });

  if (exitCode !== 0) throw new VmError(`devvm failed: ${redact(messageIn(output))}`);

  return stdout;
};

const DevvmListSchema = z.object({
  vms: z.array(
    z.object({
      name: z.string(),
      folder: z.string(),
      status: z.string(),
      git: z.optional(z.string()),
      net: z.optional(z.string()),
      image: z.optional(z.string()),
    }),
  ),
});

export const listVms = async (run: DevvmRun = runDevvm): Promise<Vm[]> => {
  const listed = await devvm(['ls', '--json'], run);

  return DevvmListSchema.parse(JSON.parse(listed)).vms.map((vm) =>
    VmSchema.parse({
      name: vm.name,
      folder: vm.folder,
      running: vm.status === 'Running',
      clone: vm.git === 'clone',
      network: vm.net ?? '',
      image: vm.image ?? '',
      desktop: (vm.image ?? '').split('+').includes('desktop'),
    }),
  );
};

// oxlint-disable-next-line visor/comments -- devvm records real paths
// devvm records a folder's real path, so /tmp on macOS is /private/tmp.
const vmOf = async (folder: string, run: DevvmRun) => {
  const real = await realpath(folder).catch(() => folder);

  return (await listVms(run)).find((vm) => vm.folder === real);
};

export const requireVm = async (folder: string, run: DevvmRun = runDevvm) => {
  const vm = await vmOf(folder, run);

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
  const setting = await git('config', '--type=bool', '--get', 'extensions.worktreeConfig');

  if (setting.stdout !== 'true') return;

  const { stdout } = await git('rev-parse', '--git-path', 'config.worktree');

  await writeFile(resolve(folder, stdout), '', { flag: 'a' });
};

const inFolder = async (folder: string, args: string[], run: DevvmRun) => {
  const vm = await requireVm(folder, run);

  return devvm([...args, '--no-input'], run, vm.folder);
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
  { folder, network, clone }: VmRequest<'create'>,
  { layers = [], memory }: Machine,
  run: DevvmRun,
) => {
  const make = [
    '--here',
    '--no-input',
    '--network',
    network,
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

  const made = await vmOf(folder, run);

  if (!made) {
    await makeVm(request, { layers, memory }, run);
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
  await inFolder(folder, ['host'], run);

  return requireVm(folder, run);
};

export const stopVm = async (folder: string, run: DevvmRun = runDevvm) => {
  const vm = await vmOf(folder, run);

  if (!vm?.running) return { stopped: false };

  await inFolder(folder, ['stop'], run);

  return { stopped: true };
};

export const restartVm = async (folder: string, run: DevvmRun = runDevvm) => {
  await inFolder(folder, ['restart'], run);

  return requireVm(folder, run);
};

export const rebuildVm = async (folder: string, run: DevvmRun = runDevvm) => {
  await inFolder(folder, ['update', '--force', '--no-export'], run);

  return requireVm(folder, run);
};

const SecretsSchema = z.object({
  secrets: z.array(z.object({ name: z.string(), used_by: z.array(z.unknown()) })),
});

// oxlint-disable-next-line visor/comments -- devvm's limit
// A secret's name can have 40 characters.
export const shortId = (text: string) =>
  createHash('sha256').update(text).digest('hex').slice(0, 10);

const LOGIN = 'visor-login-';

const forgetUnusedLogins = async (run: DevvmRun) => {
  const { secrets } = SecretsSchema.parse(JSON.parse(await devvm(['secret', '--json'], run)));

  for (const { name, used_by } of secrets) {
    if (name.startsWith(LOGIN) && !used_by.length) {
      await devvm(['secret', 'rm', name, '--force', '--no-input'], run);
    }
  }
};

export type VmLogin = { host: string; variable: string; value: string };

const FILLED = 'already gives VMs its placeholder in';

const giveLogin = async (vm: Vm, { host, variable, value }: VmLogin, run: DevvmRun) => {
  const name = `${LOGIN}${shortId(variable)}`;
  const sentTo = ['--host', host, '--env', variable, '--method', 'GET,HEAD'];
  const set = ['secret', 'set', name, ...sentTo, '--stdin', '--no-input'];

  const saved = await devvm(set, run, undefined, `${value}\n`).then(
    () => true,
    (error: unknown) => {
      if (String(error).includes(FILLED)) return false;

      throw error;
    },
  );

  if (saved) await devvm(['secret', 'use', name, '--no-input'], run, vm.folder);
};

const HELD = /^(\w+)=(devvm-proxy-managed-\S+)$/gm;

// oxlint-disable-next-line visor/comments -- how devvm's secrets behave
/**
 * Lets a VM use logins for as long as it exists, and returns the placeholder each variable holds.
 * devvm's proxy on this computer puts the login into requests that only read from its host, so the
 * VM never holds it. devvm takes one secret for a variable, so every VM shares a login, giving it
 * again changes it for all of them, and a variable the owner's own secret fills stays theirs.
 */
export const giveVmLogins = async (
  folder: string,
  logins: readonly VmLogin[],
  run: DevvmRun = runDevvm,
) => {
  const vm = await requireVm(folder, run);

  for (const login of logins) await giveLogin(vm, login, run);

  const print = `printf '%s\\n' ${logins.map(({ variable }) => `"${variable}=$${variable}"`).join(' ')}`;

  // oxlint-disable-next-line visor/comments -- devvm gives placeholders to login shells only
  const { stdout } = await vmExec(folder, folder, ['bash', '-lc', print], { capture: true }, run);

  return new Map(
    [...stdout.matchAll(HELD)].map(([, variable = '', held = '']) => [variable, held] as const),
  );
};

const UNFETCHED = 'Run devvm clone fetch first';

export const removeVm = async (folder: string, run: DevvmRun = runDevvm) => {
  const vm = await vmOf(folder, run);

  if (!vm) return { removed: true as const };

  await inFolder(folder, ['rm', '--force', '--no-export'], run).catch((error: unknown) => {
    if (!String(error).includes(UNFETCHED)) throw error;

    throw new VmError(
      'This VM has commits that aren’t on this computer yet. Bring them back first.',
    );
  });

  await forgetUnusedLogins(run);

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
  await devvm(['host', '--no-input'], run, vm.folder);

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
  shared?: boolean;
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
  { shared = false, detached = false, capture = false, tty = false, input }: ExecOptions = {},
  run: DevvmRun = runDevvm,
) => {
  const vm = await (shared ? requireSharedVm : requireVm)(folder, run);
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

export const forwardPorts = async (folder: string, ports: number[], run: DevvmRun = runDevvm) => {
  if (ports.length) await inFolder(folder, ['ports', 'add', ports.join(',')], run);
};

export const openPortRange = async (
  folder: string,
  { min, max }: PortRange,
  run: DevvmRun = runDevvm,
) => {
  await inFolder(folder, ['ports', 'add', `${min}-${max}`], run);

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
      `${vm.name} has no desktop. Run devvm layer add desktop in ${vm.folder} to make it again with one.`,
    );
  }

  const child = execa(executable('devvm'), ['desktop', '--no-open', '--no-input'], {
    cwd: vm.folder,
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
