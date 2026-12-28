import { mkdir, readdir, readFile, realpath, rm, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import type { BackgroundStatus } from '@visor/shared/background/background';
import {
  bunExecutable,
  compiledBackend,
  isCompiled,
} from '@visor/shared/build/bun-executable.node';
import { BUNDLE_ID, daemonArguments, DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import { TERMINAL_PACKAGE, unpackedDownload } from '@visor/shared/build/terminal-package.node';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import * as z from 'zod/mini';

import { capture } from '~/lib/processes/capture';
import { profileDirectories, sharedProfilePaths } from '~/server/database/profile-paths';

import { appBundle } from '../runtime/app-bundle';
import { defaultBackendResources, parseDaemonArguments } from './arguments';
import { backendEnvironment } from './launch';
import type { OwnerAccount } from './owner-environment';

// Not dev.visor.backend, which `bun run setup --service` uses for a checkout's backend. launcher.c
// knows the agent's keeper by this label.
const LABEL = `${BUNDLE_ID}.backend`;

const DESKTOP_PLATFORMS = new Set(['darwin', 'linux']);

export const startedByLoginAgent = (environment: NodeJS.ProcessEnv = process.env) =>
  environment.XPC_SERVICE_NAME === LABEL;

export const restartLoginAgent = async () => {
  const { ok, stderr } = await capture(
    ['/bin/launchctl', 'kickstart', '-k', `gui/${process.getuid?.()}/${LABEL}`],
    { env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' }, timeout: 10_000 },
  );

  if (!ok) throw new Error(`launchd couldn't restart Visor's login agent: ${stderr.trim()}`);
};

export type DaemonLaunch = { executable: string; daemon: string; root: string; resources: string };

const appDaemon = (entry: string, executable: string) => {
  if (isCompiled(entry)) {
    const daemon = compiledBackend(executable);

    return daemon === executable ? undefined : daemon;
  }

  const installed =
    entry.endsWith(`/${DESKTOP_RUNTIME.daemon}`) ||
    (basename(entry) === 'daemon.ts' && unpackedDownload(dirname(entry)));

  return installed ? resolve(entry) : undefined;
};

// oxlint-disable-next-line visor/comments -- who else starts a backend
/**
 * One started from a checkout, a dev server or a Linux service like Tower's has its own way to
 * start at login.
 */
export const daemonLaunch = (
  argv: readonly string[] = process.argv,
  executable = process.execPath,
  platform: string = process.platform,
): DaemonLaunch | undefined => {
  if (!DESKTOP_PLATFORMS.has(platform)) return undefined;

  const daemon = argv[1] && appDaemon(argv[1], executable);

  if (!daemon) return undefined;

  const options = parseDaemonArguments(argv.slice(2));

  // The agent can't carry a one-off port, so a backend started on one isn't the one to start at login.
  if (options.help || options.port !== undefined) return undefined;

  return {
    executable: bunExecutable(argv[1], executable),
    daemon,
    root: options.root ?? sharedProfilePaths().root,
    resources: options.resourcesPath ?? defaultBackendResources(),
  };
};

/**
 * Starts the backend at login as the app does: the same runtime, script, paths and clean
 * environment, never the owner's shell variables. It comes back after a crash, not after a clean
 * stop, and one that finds another backend already running exits without being retried.
 */
const loginAgentPlist = async (
  launch: DaemonLaunch,
  environment: Record<string, string>,
  runner = launch.executable,
) => {
  const { build } = await import('plist');
  const { daemon, root, resources } = launch;
  const log = profileDirectories(root).backendLog;

  const program = [
    runner,
    ...(daemonArguments(daemon) ?? []),
    '--root',
    root,
    '--resources',
    resources,
  ];

  // Interactive runs it with no more limits than an app: the backend answers the window, browsers
  // and linked instances, and an agent with no ProcessType gets launchd's light limits on CPU and
  // disk.
  return build({
    Label: LABEL,
    ProgramArguments: program,
    WorkingDirectory: resources,
    EnvironmentVariables: environment,
    StandardOutPath: log,
    StandardErrorPath: log,
    Umask: 0o077,
    ProcessType: 'Interactive',
    RunAtLoad: true,
    KeepAlive: { Crashed: true },
  });
};

const PlistSchema = z.object({ ProgramArguments: z.array(z.string()) });

const plistRoot = async (contents: string) => {
  const { parse } = await import('plist');
  const program = PlistSchema.parse(parse(contents)).ProgramArguments;
  const flag = program.indexOf('--root');

  return flag === -1 ? undefined : program[flag + 1];
};

// systemd reads % as a specifier everywhere. Paths like WorkingDirectory take the line as it is.
const unitValue = (text: string) => {
  if (/[\n\r]/.test(text)) throw new Error('A login service setting is one line.');

  return text.replaceAll('%', '%%');
};

const unitQuoted = (text: string) =>
  `"${unitValue(text)
    .replaceAll('\\', String.raw`\\`)
    .replaceAll('"', String.raw`\"`)}"`;

// The command line also reads $ as a variable.
const unitWord = (text: string) => unitQuoted(text).replaceAll('$', () => '$$');

const unitRoot = (unit: string) =>
  /^ExecStart=.* "--root" "((?:[^"\\]|\\.)*)"/m
    .exec(unit)?.[1]
    ?.replaceAll('$$', () => '$')
    .replaceAll(/\\(.)/g, '$1')
    .replaceAll('%%', '%');

const loginServiceUnit = (launch: DaemonLaunch, environment: Record<string, string>) => {
  const { executable, daemon, root, resources } = launch;
  const log = unitValue(profileDirectories(root).backendLog);

  const command = [
    executable,
    ...(daemonArguments(daemon) ?? []),
    '--root',
    root,
    '--resources',
    resources,
  ];

  return `[Unit]
Description=Visor's backend

[Service]
ExecStart=${command.map(unitWord).join(' ')}
WorkingDirectory=${unitValue(resources)}
${Object.entries(environment)
  .map(([name, value]) => `Environment=${unitQuoted(`${name}=${value}`)}`)
  .join('\n')}
StandardOutput=append:${log}
StandardError=append:${log}
UMask=0077
Restart=on-abnormal

[Install]
WantedBy=default.target
`;
};

const SERVICE = `${LABEL}.service`;

type Systemctl = (args: string[]) => Promise<void>;

// The user's own systemd, which the backend's clean environment doesn't point at by itself.
export const userSystemctl: Systemctl = async (args) => {
  const { code, stderr } = await capture(['systemctl', '--user', ...args], {
    env: { ...process.env, XDG_RUNTIME_DIR: `/run/user/${process.getuid?.()}` },
  });

  if (code !== 0) {
    throw new Error(`systemd couldn't ${args[0]} Visor's login service: ${stderr.trim()}`);
  }
};

type AgentFormat = {
  path: (account: OwnerAccount) => string;
  contents: (
    launch: DaemonLaunch,
    environment: Record<string, string>,
    runner: string,
  ) => string | Promise<string>;
  root: (contents: string) => string | undefined | Promise<string | undefined>;
  enable?: () => Promise<void>;
  disable?: () => Promise<void>;
  reload?: () => Promise<void>;
};

const agentFormat = (platform: string, systemctl: Systemctl): AgentFormat =>
  platform === 'linux'
    ? {
        path: (account) => join(account.home, '.config/systemd/user', SERVICE),
        contents: (launch, environment) => loginServiceUnit(launch, environment),
        root: unitRoot,
        enable: async () => {
          await systemctl(['daemon-reload']);
          await systemctl(['enable', SERVICE]);
        },
        disable: () => systemctl(['disable', SERVICE]),
        reload: () => systemctl(['daemon-reload']),
      }
    : {
        path: (account) => join(account.home, 'Library/LaunchAgents', `${LABEL}.plist`),
        contents: loginAgentPlist,
        root: plistRoot,
      };

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

// oxlint-disable-next-line visor/comments -- macOS names a login item after its program's file
// The program named Visor, so macOS doesn't call the item bun. The app's has the app's launcher keep
// its bun, so the backend has the app's permissions, and the terminal download's is its Bun.
const namedRunner = async (executable: string) => {
  const directory = dirname(executable);
  const { background } = DESKTOP_RUNTIME.helpers;
  const downloaded = join(directory, TERMINAL_PACKAGE.background);

  if (await exists(downloaded)) return downloaded;

  // oxlint-disable-next-line visor/comments -- file names on a Mac ignore case
  // Looked up in the listing, since asking for Visor also finds the terminal download's visor command.
  const names = await readdir(directory).catch((): string[] => []);

  return names.includes(background) ? join(directory, background) : executable;
};

const startsProfile = async (format: AgentFormat, contents: string, root: string) => {
  const written = await Promise.resolve(contents)
    .then(format.root)
    .catch(() => undefined);

  if (written === undefined || written === root) return true;

  const [existing, launched] = await Promise.all(
    [written, root].map((path) => realpath(path).catch(() => path)),
  );

  return existing === launched;
};

const writeAgent = async (format: AgentFormat, account: OwnerAccount, launch: DaemonLaunch) => {
  const path = format.path(account);
  const runner = await namedRunner(launch.executable);

  const environment = backendEnvironment(
    account,
    launch.executable,
    process.env,
    appBundle(launch.resources),
  );

  await mkdir(dirname(path), { recursive: true });
  await writeFileAtomic(path, await format.contents(launch, environment, runner), 0o644);
};

type LoginAgentOptions = {
  launch: DaemonLaunch | undefined;
  account: () => Promise<OwnerAccount>;
  platform: string;
  systemctl: Systemctl;
};

// oxlint-disable-next-line visor/comments -- when launchd and systemd act on it
/**
 * Visor's "run in the background": a LaunchAgent on a Mac, a systemd user service on
 * Linux, that starts the backend at login. It takes effect at the next login, so turning it on or
 * off never stops the backend serving this page.
 */
export const createLoginAgent = ({ launch, account, platform, systemctl }: LoginAgentOptions) => {
  const format = agentFormat(platform, systemctl);

  const startsAtLogin = async (owner: OwnerAccount, { root }: DaemonLaunch) => {
    const written = await readFile(format.path(owner), 'utf8').catch(() => undefined);

    return written !== undefined && (await startsProfile(format, written, root));
  };

  const status = async (): Promise<BackgroundStatus> => ({
    available: launch !== undefined,
    enabled: launch !== undefined && (await startsAtLogin(await account(), launch)),
  });

  return {
    status,
    setEnabled: async (enabled: boolean) => {
      if (!launch) throw new Error('Only the desktop app’s backend can run in the background.');

      const owner = await account();

      if (enabled) {
        await writeAgent(format, owner, launch);
        await format.enable?.().catch(async (error: unknown) => {
          await rm(format.path(owner), { force: true });
          throw error;
        });
      } else if (await startsAtLogin(owner, launch)) {
        await format.disable?.();
        await rm(format.path(owner), { force: true });
      }

      return status();
    },
    refresh: async () => {
      if (!launch) return;

      const owner = await account();

      if (!(await startsAtLogin(owner, launch))) return;

      await writeAgent(format, owner, launch);
      await format.reload?.();
    },
  };
};
