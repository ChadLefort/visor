import { createServer } from 'node:net';
import { basename, dirname } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { offers } from '@visor/shared/cli/cli-capabilities';
import type { PortRange } from '@visor/shared/network';
import { RequestError } from '@visor/shared/responses';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { devvmSshConfig } from '@visor/shared/vms/ssh-config.node';
import type { Vm, VmSetupStep } from '@visor/shared/vms/vm-protocol';

import { within } from '~/server/cache/promises';
import type { CliCapabilitiesReader } from '~/server/cli/capabilities';
import { captureGit } from '~/server/processes/git';
import { COPY_WORKTREES } from '~/server/runtime/vm-folder';
import {
  actOnVm,
  createVm,
  findVm,
  listVms,
  openVmPorts,
  renewVmLogins,
} from '~/server/vms/vm-cli';
import { managedCli } from '~/server/workspaces/managed-cli';

import { textOf } from './answers';
import { launchIdle } from './launches';
import type { Launching } from './launches';
import type { OwnerProfile } from './owner-profile';
import type { VmPackages } from './package';
import { forgetGonePasswords, hasPassword, passwordOf } from './passwords';
import { cronsVmPath } from './paths';
import { installOwnCli, installSkills, installVisor, stopVisor } from './put';
import type { OnStep, RunIn } from './put';
import { setupFailure } from './setup-failure';
import type { VmPorts } from './vm-ports';

const logger = getLogger(['visor', 'vm-visors']);

const PORT = 3141;
const HOST = `127.0.0.1:${PORT}`;
const READY_TRIES = 100;
const SETTLE_TRIES = 40;

// oxlint-disable-next-line visor/comments -- pnpm keeps its store in the project when home is another disk, as in a clone
const LEFT_OUT = [`${COPY_WORKTREES}/`, '.pnpm-store/'];

// oxlint-disable-next-line visor/comments -- devvm can't check a clone with a whole pnpm store in its Git status
/** Keeps what a clone holds besides its work out of its Git status and commits. */
const leaveOut = (folder: string) => `
leave_out() {
  exclude="$(git -C ${singleQuote(folder)} rev-parse --path-format=absolute --git-path info/exclude)" || return
  mkdir -p "$(dirname "$exclude")"
  for path in ${LEFT_OUT.map(singleQuote).join(' ')}; do
    grep -qsxF "$path" "$exclude" || printf '\\n%s\\n' "$path" >> "$exclude"
  done
}
leave_out || true`;

const startIn = ({ folder, clone }: Pick<Vm, 'folder' | 'clone'>) => `set -e
${clone ? leaveOut(folder) : ''}
root="$HOME/.visor-vm"
answers() { curl -s -m "$1" -o /dev/null http://${HOST}/; }
if answers 30; then exit 0; fi
${stopVisor}
cd "$root/visor/apps/app"
if [ ! -e "$HOME/.config/visor/state.sqlite" ]; then
  (umask 077 && mkdir -p "$HOME/.config/visor/credentials")
  "$root/visor/bun" src/server/vm-visors/guest-owner.ts
fi
if [ -x "$root/cli/visor" ]; then export VISOR_CLI_PATH="$root/cli/visor"; fi
VISOR_VM_FOLDER=${singleQuote(folder)} VISOR_VM_COPY=${clone ? 1 : 0} setsid nohup "$root/visor/bun" src/server/vm-visors/guest-serve.ts > "$root/visor.log" 2>&1 < /dev/null &
echo $! > "$root/pid"
for _ in $(seq 1 100); do if answers 1; then exit 0; fi; sleep 0.1; done
tail -5 "$root/visor.log" >&2
exit 1`;

const ssh = (vm: Vm, options: string[], command?: string) => [
  'ssh',
  '-F',
  devvmSshConfig(),
  '-T',
  '-o',
  'LogLevel=ERROR',
  '-o',
  'ControlPath=none',
  '-o',
  'ConnectTimeout=20',
  '-o',
  'ServerAliveInterval=15',
  ...options,
  vm.name,
  ...(command === undefined
    ? []
    : ['--', `exec bash -lc 'exec bash -c "$0"' ${singleQuote(command)}`]),
];

const PRINTED_BYTES = 1024 * 1024;
const LAUNCH_WAIT_MS = 20_000;

const runUntil =
  (signal: AbortSignal): RunIn =>
  async (vm, command, stdin = 'ignore') => {
    signal.throwIfAborted();

    const child = Bun.spawn(ssh(vm, [], command), {
      env: process.env,
      stdin,
      stdout: 'pipe',
      stderr: 'pipe',
      signal,
    });

    const [stdout, stderr, exitCode] = await Promise.all([
      textOf(child.stdout, PRINTED_BYTES),
      textOf(child.stderr, PRINTED_BYTES),
      child.exited,
    ]).catch((error: unknown) => {
      child.kill();

      throw error;
    });

    signal.throwIfAborted();

    if (exitCode !== 0) {
      throw new RequestError(
        'unavailable',
        stderr.trim() || `A command in ${vm.name} stopped with exit code ${exitCode}.`,
      );
    }

    return stdout.trim();
  };

const gitIn = async (folder: string, args: string[]) => {
  const { ok, stdout } = await captureGit(['rev-parse', ...args], { cwd: folder });

  if (!ok) {
    throw new RequestError(
      'invalid-request',
      `A VM gets a copy of a Git repository, and ${folder} isn't one.`,
    );
  }

  return stdout.trim();
};

const requireVmCopies = async (capabilities: CliCapabilitiesReader) => {
  if (offers(await capabilities(), 'vm-copies')) return;

  throw new RequestError(
    'invalid-request',
    "Update your Visor CLI to run chats in a VM. The one in use can't make VMs.",
  );
};

const forgetGone = (profile: string, signal: AbortSignal) =>
  forgetGonePasswords(profile, (_, options) => listVms(signal, options)).catch((error: unknown) => {
    signal.throwIfAborted();
    logger.warning('Couldn’t forget the passwords of VMs that are gone: {error}', { error });
  });

const make = async (folder: string, { profile, capabilities, onStep, signal }: OpenOptions) => {
  await requireVmCopies(capabilities);

  if (folder === cronsVmPath(profile)) {
    onStep('making');
    await forgetGone(profile, signal);

    return createVm({ folder, clone: false }, signal);
  }

  const [common, branch] = await Promise.all([
    gitIn(folder, ['--path-format=absolute', '--git-common-dir']),
    gitIn(folder, ['--abbrev-ref', 'HEAD']),
    forgetGone(profile, signal),
  ]);

  onStep('making');

  // oxlint-disable-next-line visor/comments -- the owner's setup files can hold keys to real services
  await managedCli().prepare(
    {
      mode: 'vm',
      clone: true,
      sourceRepo: dirname(common),
      root: dirname(folder),
      name: basename(folder),
      branch,
      setupFiles: [],
    },
    signal,
    onStep,
  );

  const vm = await findVm(folder, listVms, signal);

  if (!vm) throw new RequestError('unavailable', `devvm made no VM for ${folder}.`);

  return vm;
};

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();

    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;

      server.close(() => resolve(port));
    });
  });

const tunnelTo = async (vm: Vm, signal: AbortSignal) => {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;

  const child = Bun.spawn(
    ssh(vm, ['-N', '-o', 'ExitOnForwardFailure=yes', '-L', `127.0.0.1:${port}:${HOST}`]),
    { env: process.env, stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', signal },
  );

  for (let tries = 0; tries < READY_TRIES && child.exitCode === null; tries++) {
    if (await fetch(base, { method: 'HEAD', headers: { Host: HOST } }).catch(() => undefined)) {
      return { base, exited: child.exited, close: () => child.kill() };
    }

    await Bun.sleep(50);
  }

  child.kill();

  throw new RequestError('unavailable', `${vm.name} isn't answering.`);
};

export type GuestRequest = Pick<RequestInit, 'method' | 'body' | 'signal'> & {
  headers?: Record<string, string>;
};

const reservePorts = (run: RunIn, vm: Vm, { min, max }: PortRange) =>
  // oxlint-disable-next-line visor/comments -- Linux gives connections ports from 32768 to 60999
  // One could otherwise hold a port that a dev server is about to listen on.
  run(vm, `sudo -n sysctl -qw net.ipv4.ip_local_reserved_ports=${min}-${max}`);

const answers = (run: RunIn, vm: Vm) =>
  run(vm, 'true').then(
    () => true,
    () => false,
  );

// oxlint-disable-next-line visor/comments -- devvm lists a VM as running until it has shut down
/** Whether a VM is up and stays up, which one that's shutting down looks like at first. */
const staysUp = async (run: RunIn, { folder }: Vm, signal: AbortSignal) => {
  for (let tries = 0; tries < SETTLE_TRIES; tries++) {
    const vm = await findVm(folder, listVms, signal);

    if (!vm?.running) return false;

    if (await answers(run, vm)) return true;

    await Bun.sleep(500);
  }

  return false;
};

export const untilStopped = async <T>(work: Promise<T>, signal: AbortSignal) => {
  const { promise: stopped, reject } = Promise.withResolvers<never>();
  const stop = () => reject(signal.reason);

  signal.throwIfAborted();
  signal.addEventListener('abort', stop, { once: true });

  try {
    return await Promise.race([work, stopped]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
};

export const VM_DELETED =
  'This chat’s VM was deleted, and its messages went with it. Remove the chat to take it off your list.';

export type OpenOptions = {
  profile: string;
  visor: VmPackages;
  onStep: OnStep;
  makes: boolean;
  starts: boolean;
  ports: VmPorts;
  capabilities: CliCapabilitiesReader;
  owner: Pick<OwnerProfile, 'atConnect' | 'skills'>;
  busy: Launching['busy'];
  signal: AbortSignal;
};

const signIn = async (vm: Vm, base: string, password: string) => {
  const call = (path: string, cookie: string, { headers, ...init }: GuestRequest = {}) =>
    fetch(`${base}${path}`, {
      redirect: 'manual',
      // oxlint-disable-next-line visor/comments -- Bun's own limit on a request
      // Bun gives up on an answer after 5 minutes, however much of the body is still being sent.
      ...(init.body instanceof ReadableStream ? { timeout: false } : {}),
      ...init,
      headers: { ...headers, Host: HOST, Origin: `http://${HOST}`, Cookie: cookie },
    });

  const signedIn = await call('/api/auth/sign-in', '', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'owner', password }),
  });

  const cookie = signedIn.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');

  if (!signedIn.ok || !cookie) {
    throw new RequestError('unavailable', `${vm.name} has a Visor this computer didn't set up.`);
  }

  return (path: string, init?: GuestRequest) => call(path, cookie, init);
};

const giveOwnersThings = async (
  run: ReturnType<typeof runUntil>,
  vm: Vm,
  { owner, onStep, signal }: OpenOptions,
  logins: boolean,
) => {
  const withheld = (what: string) => (error: unknown) => {
    signal.throwIfAborted();
    logger.warning('Couldn’t give the VM at {folder} your {what}: {error}', {
      folder: vm.folder,
      what,
      error,
    });
  };

  await Promise.all([
    owner
      .skills()
      .then((skills) => installSkills(run, vm, skills, onStep))
      .catch(withheld('skills')),
    logins && renewVmLogins(vm.folder, signal).catch(withheld('registry logins')),
  ]);
};

const setUp = async (folder: string, options: OpenOptions) => {
  const { profile, visor, onStep, makes, starts, ports, owner, signal } = options;
  const run = runUntil(signal);
  const made = await findVm(folder, listVms, signal);

  const whole = made && (!made.clone || (await hasPassword(profile, made)));

  if (!whole && !makes) {
    throw new RequestError('not-found', VM_DELETED);
  }

  if (whole && !starts && !(made.running && (await staysUp(run, made, signal)))) {
    throw new RequestError('vm-stopped', 'This chat’s VM is stopped.');
  }

  if (!whole) await visor.found();

  const copy = visor.get();

  // oxlint-disable-next-line visor/comments -- making the VM can fail first, and then nothing awaits the copy
  copy.catch(() => {});

  const vm = whole ? made : await make(folder, options);

  onStep('starting');

  const up = vm.running && (await answers(run, vm));

  if (!up) await actOnVm('start', folder, { signal });

  const password = await passwordOf(vm, profile);

  if (!(await visor.held())) onStep('getting');

  await installVisor(run, vm, await untilStopped(copy, signal), onStep);
  await installOwnCli(run, vm, onStep);

  await giveOwnersThings(run, vm, options, Boolean(whole) && !up);
  onStep('starting');
  await run(vm, startIn(vm), new Blob([password]));

  const tunnel = await tunnelTo(vm, signal);

  try {
    const request = await signIn(vm, tunnel.base, password);

    const range = await ports(vm.name);

    await Promise.all([reservePorts(run, vm, range), openVmPorts(folder, range, signal)]);
    await owner.atConnect(folder, request, range);

    // oxlint-disable-next-line visor/comments -- a launch starts a VM that's shutting down
    // So a running VM gets its launch only here, once its Visor has answered. It can also cut what the
    // VM has open to the internet, so chats wait for it.
    if (up && whole) await within(launchIdle(folder, options), LAUNCH_WAIT_MS, false);

    return { request, exited: tunnel.exited, close: tunnel.close };
  } catch (error) {
    tunnel.close();

    throw error;
  }
};

export const openGuest = async (folder: string, options: OpenOptions) => {
  let step: VmSetupStep | undefined;

  const onStep = (next: VmSetupStep) => {
    step = next;
    options.onStep(next);
  };

  try {
    return await setUp(folder, { ...options, onStep });
  } catch (error) {
    options.signal.throwIfAborted();

    throw setupFailure(step, error);
  }
};

export type Guest = Awaited<ReturnType<typeof openGuest>>;
