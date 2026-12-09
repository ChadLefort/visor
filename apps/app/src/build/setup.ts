import { access, chmod, mkdir, readFile, realpath } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { shortNameOf } from '@visor/shared/sharing/network-names';
import { $ } from 'bun';
import { build } from 'plist';

import { sharedProfilePaths } from '../server/database/profile-paths';
import { searchPath } from '../server/setup/search-path';

const REPO = resolve(import.meta.dir, '../../../..');
const APP = join(REPO, 'apps/app');
const CLI = 'src/server/local-backend/cli.ts';
const PROFILE = sharedProfilePaths();
const LAUNCH_AGENT = 'dev.visor.backend';
export const SYSTEMD_SERVICE = 'visor';

const systemdUnitPath = (home: string) =>
  join(home, '.config/systemd/user', `${SYSTEMD_SERVICE}.service`);

export const setupHelp = `Sets up Visor on this Mac or Linux machine. Safe to run again.

Usage: bun run setup [--service] [--hostname visor-NAME.local] [--no-start] [--no-voice]

  --service    Run the backend in the background: a systemd user service on Linux, a
               LaunchAgent on macOS. It shares over LAN HTTPS for a reverse proxy or phones.
  --hostname   The .local name sharing answers to, like visor-server.local. The service sets
               it each time it starts (default: the network name in Settings, Instances).
               Visor issues its certificate.
  --no-start   Install the service without starting it.
  --no-voice   Skip ffmpeg, Piper and whisper.cpp.
`;

export type SetupOptions = { service: boolean; start: boolean; voice: boolean; hostname?: string };

const SETUP_FLAGS = {
  help: { type: 'boolean', default: false },
  service: { type: 'boolean', default: false },
  'no-start': { type: 'boolean', default: false },
  'no-voice': { type: 'boolean', default: false },
  hostname: { type: 'string' },
} as const;

const readSetupFlags = (args: string[]) => {
  try {
    return parseArgs({ args, options: SETUP_FLAGS }).values;
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}\nUse --help.`, {
      cause: error,
    });
  }
};

export const parseSetupArguments = (args: string[]): SetupOptions | 'help' => {
  const flags = readSetupFlags(args);

  if (flags.help) return 'help';

  const { hostname } = flags;

  if (hostname !== undefined && !shortNameOf(hostname)) {
    throw new Error(`--hostname takes a visor-NAME.local name, not ${hostname}. Use --help.`);
  }

  return {
    service: flags.service,
    start: !flags['no-start'],
    voice: !flags['no-voice'],
    ...(hostname ? { hostname } : {}),
  };
};

const shareArguments = (hostname: string | undefined) =>
  hostname ? `share --hostname ${hostname}` : 'share';

export const systemdUnit = (repo: string, hostname: string | undefined, bun: string) => `[Unit]
Description=Visor backend

[Service]
# The CLI starts the backend as its own process and returns, so the unit stays active after it exits.
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=${repo}
ExecStart="${bun}" ${CLI} start
# LAN HTTPS for a reverse proxy or phones; the backend keeps running if this fails.
ExecStart=-"${bun}" ${CLI} ${shareArguments(hostname)}
ExecStop="${bun}" ${CLI} stop
TimeoutStartSec=180
TimeoutStopSec=120

[Install]
WantedBy=default.target
`;

export const systemdCheckout = async (home: string) =>
  /^WorkingDirectory=(.+)$/m
    .exec(await readFile(systemdUnitPath(home), 'utf8').catch(() => ''))?.[1]
    ?.trim();

// launchd keeps a job's processes only while it runs, so the detached backend needs AbandonProcessGroup.
export const launchAgent = (repo: string, hostname: string | undefined, log: string, bun: string) =>
  build({
    Label: LAUNCH_AGENT,
    ProgramArguments: [
      '/bin/sh',
      '-c',
      `"$0" ${CLI} start && "$0" ${CLI} ${shareArguments(hostname)}`,
      bun,
    ],
    WorkingDirectory: repo,
    RunAtLoad: true,
    AbandonProcessGroup: true,
    StandardErrorPath: log,
  });

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

const step = (label: string) => console.log(`\n• ${label}`);

const VOICE_PATH = searchPath();

const has = (name: string) => Boolean(Bun.which(name, { PATH: VOICE_PATH }));

const tryRun = async (label: string, run: () => Promise<unknown>) => {
  try {
    await run();
  } catch {
    console.log(`  Couldn't ${label}; voice features that need it stay off.`);
  }
};

const installPiper = async () => {
  if (has('piper')) return;

  if (has('uv')) await tryRun('install Piper', () => $`uv tool install piper-tts`);
  else if (has('pipx')) await tryRun('install Piper', () => $`pipx install piper-tts`);
  else console.log('  Install uv or pipx, then run setup again for Piper.');
};

// apt has no whisper.cpp, and installs pipx where Homebrew would install uv.
const APT_PACKAGES: Record<string, string[]> = { ffmpeg: ['ffmpeg'], uv: ['pipx'] };

// Homebrew installs the same tools on macOS and Linux; apt is the fallback on Linux without it.
const installVoice = async () => {
  const missing = [
    has('ffmpeg') ? undefined : 'ffmpeg',
    has('whisper-cli') ? undefined : 'whisper-cpp',
    has('piper') || has('uv') || has('pipx') ? undefined : 'uv',
  ].filter((name) => name !== undefined);

  const brew = Bun.which('brew', { PATH: VOICE_PATH });

  if (missing.length && brew) {
    await tryRun(`install ${missing.join(', ')}`, () => $`${brew} install ${missing}`);
  } else if (missing.length && process.platform === 'linux' && has('apt-get')) {
    const packages = missing.flatMap((name) => APT_PACKAGES[name] ?? []);

    await tryRun(
      `install ${packages.join(' and ')}`,
      () => $`sudo DEBIAN_FRONTEND=noninteractive apt-get install -y ${packages}`,
    );
  } else if (missing.length) console.log(`  Install Homebrew, then ${missing.join(', ')}.`);

  await installPiper();

  if (!has('whisper-cli')) {
    console.log(
      '  Install whisper-cpp with Homebrew, or build whisper-cli from github.com/ggml-org/whisper.cpp, to hear voice messages.',
    );
  }
};

// The prompts need this terminal, which Bun's shell doesn't hand over.
const prompted = async (command: string[], failure: string) => {
  const prompt = Bun.spawn([process.execPath, ...command], {
    cwd: APP,
    // Named, since Bun otherwise hands a child the environment it started with, not this one.
    env: process.env,
    stdio: ['inherit', 'inherit', 'inherit'],
  });

  if ((await prompt.exited) !== 0) throw new Error(failure);
};

// A profile copied from another machine has no device key for this one, so local sign-in is refused.
const enrollCopiedProfile = async (database: string) => {
  // Imported here because setup installs the packages it needs.
  const [{ sharedDeviceCredential }, canonical] = await Promise.all([
    import('../server/auth/profiles/shared-profile'),
    realpath(database),
  ]);

  const credential = sharedDeviceCredential(canonical);

  if (await exists(credential)) return;

  console.log("  Copied profile: trust this machine as the owner's device.");
  // Enrollment needs the database to itself.
  await $`${process.execPath} ${CLI} stop`.cwd(APP);

  await prompted(
    [
      'src/server/auth/profiles/local-owner.ts',
      '--profile',
      canonical,
      '--backup',
      join(PROFILE.root, `state-before-enroll-${Date.now()}.sqlite`),
      '--credential',
      credential,
    ],
    'Device enrollment did not finish.',
  );
};

const createProfile = async () => {
  step('Preparing the private profile');
  await mkdir(PROFILE.credentials, { recursive: true, mode: 0o700 });
  await chmod(PROFILE.root, 0o700);

  const database = PROFILE.database;

  if (!process.stdin.isTTY) return;

  if (await exists(database)) {
    await enrollCopiedProfile(database);

    return;
  }

  console.log('  New profile: choose the owner password other devices sign in with.');
  await prompted(['run', 'owner:setup'], 'Owner setup did not finish.');
};

const installSystemdService = async ({ hostname, start }: SetupOptions) => {
  const unit = systemdUnitPath(homedir());
  const user = userInfo().username;

  await mkdir(dirname(unit), { recursive: true });
  await Bun.write(unit, systemdUnit(APP, hostname, process.execPath));
  await $`systemctl --user daemon-reload`;
  await $`systemctl --user enable ${SYSTEMD_SERVICE}`.quiet();

  // Without lingering, user services stop at logout and don't start at boot.
  if ((await $`loginctl show-user ${user} -p Linger --value`.text()).trim() !== 'yes') {
    await $`sudo loginctl enable-linger ${user}`;
  }

  if (start) await $`systemctl --user restart ${SYSTEMD_SERVICE}`;

  console.log(`  Installed ${unit}. Logs: journalctl --user -u ${SYSTEMD_SERVICE}`);
};

const installLaunchAgent = async ({ hostname, start }: SetupOptions) => {
  const plist = join(homedir(), 'Library/LaunchAgents', `${LAUNCH_AGENT}.plist`);
  const domain = `gui/${process.getuid?.()}`;

  await mkdir(dirname(plist), { recursive: true });
  await Bun.write(
    plist,
    launchAgent(APP, hostname, join(PROFILE.root, 'launchd.log'), process.execPath),
  );
  await $`launchctl bootout ${domain}/${LAUNCH_AGENT}`.quiet().nothrow();

  if (start) await $`launchctl bootstrap ${domain} ${plist}`;

  console.log(`  Installed ${plist}. It starts the backend at login.`);
};

const setup = async (options: SetupOptions) => {
  const platform = process.platform;

  if (platform !== 'darwin' && platform !== 'linux') {
    throw new Error('Setup supports macOS and Linux.');
  }

  step('Installing dependencies');
  await $`${process.execPath} install --frozen-lockfile`.cwd(REPO);
  step('Building the app');
  await $`${process.execPath} run build`.cwd(REPO).quiet();
  await createProfile();

  if (options.voice) {
    step('Checking voice tools (ffmpeg, Piper, whisper.cpp)');
    await installVoice();
  }

  if (!options.service) {
    console.log('\nDone. Start it with bun run backend:start, or run setup with --service.');

    return;
  }

  step(platform === 'darwin' ? 'Installing the LaunchAgent' : 'Installing the systemd service');
  await (platform === 'darwin' ? installLaunchAgent(options) : installSystemdService(options));
  console.log('\nDone. Check it with bun run backend:status.');
};

if (import.meta.main) {
  const options = parseSetupArguments(process.argv.slice(2));

  if (options === 'help') console.log(setupHelp);
  else await setup(options);
}
