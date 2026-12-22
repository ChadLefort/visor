import { createServer } from 'node:net';
import { basename, dirname, join } from 'node:path';

import { offers } from '@visor/shared/cli/cli-capabilities';
import type { PortRange } from '@visor/shared/network';
import { defaultWorktreeDirectory } from '@visor/shared/projects/projects';
import { RequestError } from '@visor/shared/responses';
import { SettingsSnapshotSchema } from '@visor/shared/settings/settings';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { devvmSshConfig } from '@visor/shared/vms/ssh-config.node';
import type { Vm, VmDoing } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import type { CliCapabilitiesReader } from '~/server/cli/capabilities';
import { namedCli } from '~/server/cli/executable';
import { captureGit } from '~/server/processes/git';
import { actOnVm, listVms } from '~/server/vms/vm-cli';
import { managedCli } from '~/server/workspaces/managed-cli';

import type { VmPackages } from './package';
import { forgetGonePasswords, hasPassword, passwordOf } from './passwords';
import type { VmPorts } from './vm-ports';

const PORT = 3141;
const HOST = `127.0.0.1:${PORT}`;
const READY_TRIES = 100;
const SETTLE_TRIES = 40;

const LAUNCHER = `#!/bin/sh
root="$HOME/.visor-vm"
exec "$root/visor/bun" --no-install "$root/cli/visor.js" "$@"`;

const unpack = (name: 'visor' | 'cli', after = '') => `set -e
root="$HOME/.visor-vm"
mkdir -p "$root"
rm -rf "$root/next" && mkdir "$root/next"
tar -xzf - -C "$root/next"
${after}
if [ -f "$root/pid" ]; then kill "$(cat "$root/pid")" 2>/dev/null || true; fi
rm -rf "$root/${name}" && mv "$root/next" "$root/${name}"`;

const LAUNCH = `printf '%s\\n' ${singleQuote(LAUNCHER)} > "$root/next/visor" && chmod 755 "$root/next/visor"`;

// oxlint-disable-next-line visor/comments -- devvm gives root the folders above a clone
// So the folder beside the project that its worktrees go in is made for the agent here.
const worktreesOf = (folder: string) => {
  const directory = singleQuote(defaultWorktreeDirectory(folder));

  return `[ -d ${directory} ] || sudo -n install -d -o "$(id -u)" -g "$(id -g)" ${directory}`;
};

const startIn = ({ folder, clone }: Pick<Vm, 'folder' | 'clone'>) => `set -e
${clone ? worktreesOf(folder) : ''}
root="$HOME/.visor-vm"
answers() { curl -s -o /dev/null http://${HOST}/; }
if answers; then exit 0; fi
cd "$root/visor/apps/app"
if [ ! -e "$HOME/.config/visor/state.sqlite" ]; then
  (umask 077 && mkdir -p "$HOME/.config/visor/credentials")
  "$root/visor/bun" src/server/vm-visors/guest-owner.ts
fi
if [ -x "$root/cli/visor" ]; then export VISOR_CLI_PATH="$root/cli/visor"; fi
VISOR_VM_FOLDER=${singleQuote(folder)} setsid nohup "$root/visor/bun" src/server/vm-visors/guest-serve.ts > "$root/visor.log" 2>&1 < /dev/null &
echo $! > "$root/pid"
for _ in $(seq 1 100); do if answers; then exit 0; fi; sleep 0.1; done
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
  ...options,
  vm.name,
  ...(command === undefined
    ? []
    : ['--', `exec bash -lc 'exec bash -c "$0"' ${singleQuote(command)}`]),
];

type RunIn = (vm: Vm, command: string, stdin?: Blob | 'ignore') => Promise<string>;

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
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    signal.throwIfAborted();

    if (exitCode !== 0) {
      throw new RequestError(
        'unavailable',
        `Visor couldn't start in ${vm.name}: ${stderr.trim().slice(-300) || `exit ${exitCode}`}`,
      );
    }

    return stdout.trim();
  };

type OnStep = (step: VmDoing) => void;

type Part = { name: 'visor' | 'cli'; version: string; contents: Blob; after?: string };

const put = async (
  run: RunIn,
  vm: Vm,
  { name, version, contents, after }: Part,
  onStep: OnStep,
) => {
  const marker = `"$HOME/.visor-vm/${name === 'visor' ? 'version' : 'cli-version'}"`;
  const installed = await run(vm, `cat ${marker} 2>/dev/null || true`);

  if (installed === version) return;

  onStep('installing');

  await run(vm, unpack(name, after), contents);
  await run(vm, `printf %s ${singleQuote(version)} > ${marker}`);
};

const installOwnCli = async (run: RunIn, vm: Vm, onStep: OnStep) => {
  const named = namedCli();
  const bundle = `${named}-bundle`;
  const script = Bun.file(join(bundle, 'visor.js'));

  if (!named || !(await script.exists())) return;

  const packed = Bun.spawn(['tar', '--no-xattrs', '-czf', '-', '-C', bundle, '.'], {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const contents = await new Response(packed.stdout).blob();
  const version = `${script.lastModified}-${script.size}`;

  await put(run, vm, { name: 'cli', version, contents, after: LAUNCH }, onStep);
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

const make = async (folder: string, { profile, capabilities, onStep, signal }: OpenOptions) => {
  await requireVmCopies(capabilities);
  onStep('making');

  const [common, branch] = await Promise.all([
    gitIn(folder, ['--path-format=absolute', '--git-common-dir']),
    gitIn(folder, ['--abbrev-ref', 'HEAD']),
    forgetGonePasswords(profile, () => listVms(signal)),
  ]);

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

  const vm = (await listVms(signal)).find((item) => item.folder === folder);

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

const givePorts = async (
  run: RunIn,
  vm: Vm,
  request: (path: string, init?: GuestRequest) => Promise<Response>,
  managedPortRange: PortRange,
) => {
  // oxlint-disable-next-line visor/comments -- Linux gives connections ports from 32768 to 60999
  // One could otherwise hold a port that a dev server is about to listen on.
  const reserved = `${managedPortRange.min}-${managedPortRange.max}`;

  await run(vm, `sudo -n sysctl -qw net.ipv4.ip_local_reserved_ports=${reserved}`);

  const { settings, revision } = z.parse(
    SettingsSnapshotSchema,
    await (await request('/api/settings')).json(),
  );

  if (Bun.deepEquals(settings.managedPortRange, managedPortRange)) return;

  await request('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision, settings: { ...settings, managedPortRange } }),
  });
};

const answers = (run: RunIn, vm: Vm) =>
  run(vm, 'true').then(
    () => true,
    () => false,
  );

// oxlint-disable-next-line visor/comments -- devvm lists a VM as running until it has shut down
/** Whether a VM is up and stays up, which one that's shutting down looks like at first. */
const staysUp = async (run: RunIn, { folder }: Vm, signal: AbortSignal) => {
  for (let tries = 0; tries < SETTLE_TRIES; tries++) {
    const vm = (await listVms(signal)).find((item) => item.folder === folder);

    if (!vm?.running) return false;

    if (await answers(run, vm)) return true;

    await Bun.sleep(500);
  }

  return false;
};

const untilStopped = async <T>(work: Promise<T>, signal: AbortSignal) => {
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

export type OpenOptions = {
  profile: string;
  visor: VmPackages;
  onStep: OnStep;
  makes: boolean;
  starts: boolean;
  ports: VmPorts;
  capabilities: CliCapabilitiesReader;
  signal: AbortSignal;
};

const signIn = async (vm: Vm, base: string, password: string) => {
  const call = (path: string, cookie: string, { headers, ...init }: GuestRequest = {}) =>
    fetch(`${base}${path}`, {
      redirect: 'manual',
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

export const openGuest = async (folder: string, options: OpenOptions) => {
  const { profile, visor, onStep, makes, starts, ports, signal } = options;
  const run = runUntil(signal);
  const made = (await listVms(signal)).find((item) => item.folder === folder);

  const whole = made && (!made.clone || (await hasPassword(profile, made)));

  if (!whole && !makes) {
    throw new RequestError(
      'not-found',
      'This chat’s VM was deleted, and its messages went with it. Remove the chat to take it off your list.',
    );
  }

  if (whole && !starts && !(made.running && (await staysUp(run, made, signal)))) {
    onStep('stopped');

    throw new RequestError('unavailable', 'This chat’s VM is stopped.');
  }

  if (!whole) await visor.found();

  const copy = visor.get();

  // oxlint-disable-next-line visor/comments -- making the VM can fail first, and then nothing awaits the copy
  copy.catch(() => {});

  const vm = whole ? made : await make(folder, options);

  onStep('starting');

  if (!(vm.running && (await answers(run, vm)))) await actOnVm('start', folder, signal);

  const password = await passwordOf(vm, profile);

  if (!(await visor.held())) onStep('getting');

  const { path, version } = await untilStopped(copy, signal);

  await put(run, vm, { name: 'visor', version, contents: Bun.file(path) }, onStep);
  await installOwnCli(run, vm, onStep);
  onStep('starting');
  await run(vm, startIn(vm), new Blob([password]));

  const tunnel = await tunnelTo(vm, signal);

  try {
    const request = await signIn(vm, tunnel.base, password);

    await givePorts(run, vm, request, await ports(vm.name));

    return { request, exited: tunnel.exited, close: tunnel.close };
  } catch (error) {
    tunnel.close();

    throw error;
  }
};

export type Guest = Awaited<ReturnType<typeof openGuest>>;
