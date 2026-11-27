import { existsSync } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import type { BackgroundStatus } from '@visor/shared/background';
import { BUNDLE_ID, DESKTOP_RUNTIME } from '@visor/shared/desktop-runtime';

import { sharedProfilePaths } from '@/server/database/profile-paths';

import { writeFileAtomic } from '../files/write-atomic';
import { capture } from '../processes/capture';
import { appBundle } from '../runtime/app-bundle';
import { defaultBackendResources, parseDaemonArguments } from './arguments';
import { backendEnvironment } from './launch';
import { type OwnerAccount, resolveOwnerAccount } from './owner-environment';

// Not dev.visor.backend, which `bun run setup --service` uses for a checkout's backend. launcher.c
// knows the agent's keeper by this label.
const LABEL = `${BUNDLE_ID}.backend`;

const DESKTOP_PLATFORMS = new Set(['darwin', 'linux']);

/** Whether the Mac's login agent started this backend: launchd names its job in XPC_SERVICE_NAME. */
export const startedByLoginAgent = (environment: NodeJS.ProcessEnv = process.env) =>
  environment.XPC_SERVICE_NAME === LABEL;

/**
 * Has launchd stop the login agent's backend, which drains it as any stop does, and start it again
 * as a fresh process. Called from that backend, it ends this process.
 */
export const restartLoginAgent = async () => {
  const { ok, stderr } = await capture(
    ['/bin/launchctl', 'kickstart', '-k', `gui/${process.getuid?.()}/${LABEL}`],
    { env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' }, timeout: 10_000 },
  );

  if (!ok) throw new Error(`launchd couldn't restart Visor's login agent: ${stderr.trim()}`);
};

/** How this backend daemon was started: the runtime, its script and the paths it was given. */
export type DaemonLaunch = { executable: string; script: string; root: string; resources: string };

/**
 * This process's own launch when it's the desktop app's backend daemon, so a login agent can start
 * it the same way. One started from a checkout, a dev server or a Linux service like Tower's has its
 * own way to start.
 */
export const daemonLaunch = (
  argv: readonly string[] = process.argv,
  executable = process.execPath,
  platform: string = process.platform,
): DaemonLaunch | undefined => {
  const script = argv[1];

  if (!DESKTOP_PLATFORMS.has(platform) || !script?.endsWith(`/${DESKTOP_RUNTIME.daemon}`))
    return undefined;

  const options = parseDaemonArguments(argv.slice(2));

  // The agent can't carry a one-off port, so a backend started on one isn't the one to start at login.
  if (options.help || options.port !== undefined) return undefined;

  return {
    executable,
    script: resolve(script),
    root: options.root ?? sharedProfilePaths().root,
    resources: options.resourcesPath ?? defaultBackendResources(),
  };
};

const string = (text: string) => `<string>${Bun.escapeHTML(text)}</string>`;

/**
 * Starts the backend at login as the app does: the same runtime, script, paths and clean
 * environment, never the owner's shell variables. It comes back after a crash, not after a clean
 * stop, and one that finds another backend already running exits without being retried.
 */
export const loginAgentPlist = (
  launch: DaemonLaunch,
  environment: Record<string, string>,
  runner = launch.executable,
) => {
  const { script, root, resources } = launch;
  const log = join(root, 'backend.log');
  const program = [runner, '--no-env-file', script, '--root', root, '--resources', resources];

  // Interactive runs it with no more limits than an app: the backend answers the window, browsers
  // and linked instances, and an agent with no ProcessType gets launchd's light limits on CPU and
  // disk.
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${string(LABEL)}
  <key>ProgramArguments</key>
  <array>${program.map(string).join('')}</array>
  <key>WorkingDirectory</key>${string(resources)}
  <key>EnvironmentVariables</key>
  <dict>${Object.entries(environment)
    .map(([name, value]) => `<key>${Bun.escapeHTML(name)}</key>${string(value)}`)
    .join('')}</dict>
  <key>StandardOutPath</key>${string(log)}
  <key>StandardErrorPath</key>${string(log)}
  <key>Umask</key><integer>63</integer>
  <key>ProcessType</key>${string('Interactive')}
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key>
  <dict><key>Crashed</key><true/></dict>
</dict>
</plist>
`;
};

// systemd reads % as a specifier everywhere. Paths like WorkingDirectory take the line as it is.
const unitValue = (text: string) => {
  if (/[\n\r]/.test(text)) throw new Error('A login service setting is one line.');

  return text.replaceAll('%', '%%');
};

// A quoted value, as Environment takes one.
const unitQuoted = (text: string) =>
  `"${unitValue(text).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;

// The command line also reads $ as a variable.
const unitWord = (text: string) => unitQuoted(text).replaceAll('$', () => '$$');

/**
 * The Linux app's agent, a systemd user service that starts the backend at login as the LaunchAgent
 * does on a Mac: the same command, clean environment and private log, back after a crash only.
 */
export const loginServiceUnit = (launch: DaemonLaunch, environment: Record<string, string>) => {
  const { executable, script, root, resources } = launch;
  const log = unitValue(join(root, 'backend.log'));
  const command = [executable, '--no-env-file', script, '--root', root, '--resources', resources];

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
const userSystemctl: Systemctl = async (args) => {
  const { code, stderr } = await capture(['systemctl', '--user', ...args], {
    env: { ...process.env, XDG_RUNTIME_DIR: `/run/user/${process.getuid?.()}` },
  });

  if (code !== 0)
    throw new Error(`systemd couldn't ${args[0]} Visor's login service: ${stderr.trim()}`);
};

type AgentFormat = {
  path: (account: OwnerAccount) => string;
  /** The file's text; `runner` is the program that starts the backend, where the format uses one. */
  contents: (launch: DaemonLaunch, environment: Record<string, string>, runner: string) => string;
  // What else turns it on, off or reads it anew, beyond writing or removing the file.
  enable?: () => Promise<void>;
  disable?: () => Promise<void>;
  reload?: () => Promise<void>;
};

const agentFormat = (platform: string, systemctl: Systemctl): AgentFormat =>
  platform === 'linux'
    ? {
        path: (account) => join(account.home, '.config/systemd/user', SERVICE),
        contents: (launch, environment) => loginServiceUnit(launch, environment),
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
      };

// A container's backend runs on software the computer's own systemd can't see.
const inContainer = () => existsSync('/run/.containerenv') || existsSync('/.dockerenv');

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

const writeAgent = async (format: AgentFormat, account: OwnerAccount, launch: DaemonLaunch) => {
  const path = format.path(account);

  // The app's Visor program, the name macOS shows for the item, has the app's launcher keep its bun,
  // so the backend has the app's permissions.
  const named = join(dirname(launch.executable), DESKTOP_RUNTIME.helpers.background);
  const runner = (await exists(named)) ? named : launch.executable;

  // The manifest, bundled CLIs and skills, as when the app starts the backend itself.
  const environment = backendEnvironment(
    account,
    launch.executable,
    process.env,
    appBundle(launch.resources),
  );

  await mkdir(dirname(path), { recursive: true });
  await writeFileAtomic(path, format.contents(launch, environment, runner), 0o644);
};

type LoginAgentOptions = {
  launch?: DaemonLaunch;
  account?: () => Promise<OwnerAccount>;
  platform?: string;
  systemctl?: Systemctl;
  contained?: boolean;
};

/**
 * The desktop app's "run in the background": a LaunchAgent on a Mac, a systemd user service on
 * Linux, that starts the backend at login. It takes effect at the next login, so turning it on or
 * off never stops the backend serving this page.
 */
export const createLoginAgent = ({
  launch: own = daemonLaunch(),
  account = resolveOwnerAccount,
  platform = process.platform,
  systemctl,
  contained = platform === 'linux' && inContainer(),
}: LoginAgentOptions = {}) => {
  const format = agentFormat(platform, systemctl ?? userSystemctl);

  // A container can't start anything on the host.
  const usable = async () => (contained ? undefined : own);

  const status = async (): Promise<BackgroundStatus> => {
    const launch = await usable();

    return {
      available: launch !== undefined,
      enabled: launch !== undefined && (await exists(format.path(await account()))),
    };
  };

  return {
    status,
    setEnabled: async (enabled: boolean) => {
      const launch = await usable();

      if (!launch) throw new Error('Only the desktop app’s backend can run in the background.');

      const owner = await account();

      if (enabled) {
        await writeAgent(format, owner, launch);
        // A service systemd wouldn't take must not read as on.
        await format.enable?.().catch(async (error: unknown) => {
          await rm(format.path(owner), { force: true });
          throw error;
        });
      } else {
        await format.disable?.();
        await rm(format.path(owner), { force: true });
      }

      return status();
    },
    /** Points an enabled agent at this backend's paths, which an app update can move. */
    refresh: async () => {
      const launch = await usable();

      if (!launch) return;

      const owner = await account();

      if (!(await exists(format.path(owner)))) return;

      await writeAgent(format, owner, launch);
      await format.reload?.();
    },
  };
};
