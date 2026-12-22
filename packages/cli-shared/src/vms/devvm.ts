import { mkdir, realpath } from 'node:fs/promises';

import { contains } from '@visor/shared/profile/paths.node';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { devvmSshConfig } from '@visor/shared/vms/ssh-config.node';
import { VmSchema } from '@visor/shared/vms/vm-protocol';
import type { Vm, VmDesktop, VmRequest } from '@visor/shared/vms/vm-protocol';
import { execa } from 'execa';
import * as z from 'zod/mini';

import { forwardSignals, SUPERVISE } from '../supervise/supervise';
import type { SuperviseOptions } from '../supervise/supervise';

class VmError extends Error {
  override name = 'VmError';
}

export type DevvmRun = (
  command: 'devvm' | 'ssh',
  args: string[],
  options?: SuperviseOptions & { cwd?: string },
) => Promise<{ stdout: string; output: string; exitCode: number }>;

const MISSING = {
  devvm: "devvm isn't installed. Install it from https://devvm.dev to run commands in a VM.",
  ssh: "ssh isn't installed.",
};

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
    stdin: options.heartbeat ? 'pipe' : 'ignore',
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

const devvm = async (args: string[], run: DevvmRun, cwd?: string) => {
  const { stdout, output, exitCode } = await run('devvm', args, { cwd });

  if (exitCode !== 0) {
    throw new VmError(`devvm ${args.join(' ')} failed: ${output.trim().slice(-500)}`);
  }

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

export const createVm = async (
  { folder, network, gitProtect }: VmRequest<'create'>,
  run: DevvmRun = runDevvm,
) => {
  await mkdir(folder, { recursive: true });

  if (!(await vmOf(folder, run))) {
    await devvm(
      [
        '--no-input',
        '--network',
        network,
        '--ports',
        'none',
        ...(gitProtect ? [] : ['--no-git-protect']),
      ],
      run,
      folder,
    );
  }

  return requireVm(folder, run);
};

const inFolder = async (folder: string, args: string[], run: DevvmRun) => {
  const vm = await requireVm(folder, run);

  return devvm([...args, '--no-input'], run, vm.folder);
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

export const removeVm = async (folder: string, run: DevvmRun = runDevvm) => {
  if (await vmOf(folder, run)) await inFolder(folder, ['rm', '--force', '--no-export'], run);

  return { removed: true as const };
};

export const fetchClone = async (folder: string, run: DevvmRun = runDevvm): Promise<unknown> =>
  JSON.parse(await inFolder(folder, ['clone', 'fetch', '--json'], run));

const IN_FOLDER = 'cd -- "$1" && shift && exec "$@"';

type ExecOptions = { detached?: boolean; capture?: boolean };

export const vmExec = async (
  folder: string,
  cwd: string,
  argv: string[],
  { detached = false, capture = false }: ExecOptions = {},
  run: DevvmRun = runDevvm,
) => {
  const vm = await requireVm(folder, run);

  if (!contains(vm.folder, await realpath(cwd).catch(() => cwd))) {
    throw new VmError(`${cwd} isn't inside ${vm.folder}, the folder the VM mounts.`);
  }

  // oxlint-disable-next-line visor/comments -- devvm's ssh port can change at each start
  // Starting a running VM only refreshes its ssh entry, whose port can change at each start.
  await devvm(['host', '--no-input'], run, vm.folder);

  // oxlint-disable-next-line visor/comments -- ssh hands its command to the VM's login shell, which may be zsh
  // The VM's login shell parses what ssh sends, so every word after bash -c goes quoted.
  const remote = [
    'exec',
    'bash',
    '-c',
    SUPERVISE,
    'vm-exec',
    '',
    'sh',
    '-c',
    IN_FOLDER,
    'vm-exec',
    cwd,
    ...argv,
  ]
    .map((word, index) => (index < 3 ? word : singleQuote(word)))
    .join(' ');

  return run('ssh', ['-F', devvmSshConfig(), '-T', '-o', 'LogLevel=ERROR', vm.name, '--', remote], {
    stream: !capture,
    heartbeat: true,
    detached,
  });
};

export const forwardPort = async (folder: string, port: number, run: DevvmRun = runDevvm) => {
  await inFolder(folder, ['ports', 'add', String(port)], run);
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
