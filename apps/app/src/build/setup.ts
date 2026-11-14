import { access, chmod, mkdir, realpath } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { $ } from 'bun';

import { sharedProfilePaths } from '../server/database/profile-paths';
import {
  DEFAULT_HOSTNAME,
  LOCAL_HOSTNAME,
  sharingTlsFiles,
} from '../server/local-backend/sharing/rules';
import { searchPath } from '../server/setup/search-path';

// The workspace installs and builds at the repository root; the backend runs from the app's folder.
const REPO = resolve(import.meta.dir, '../../../..');
const APP = join(REPO, 'apps/app');
const CLI = 'src/server/local-backend/cli.ts';
const PROFILE = sharedProfilePaths();
const TLS = sharingTlsFiles(PROFILE.root);
const LAUNCH_AGENT = 'dev.visor.backend';

export const setupHelp = `Sets up Visor on this Mac or Linux machine. Safe to run again.

Usage: bun run setup [--service] [--hostname NAME.local] [--no-start] [--no-voice]

  --service    Run the backend in the background: a systemd user service on Linux, a
               LaunchAgent on macOS. It shares over LAN HTTPS for a reverse proxy or phones.
  --hostname   The .local name sharing answers to (default visor.local).
  --no-start   Install the service without starting it.
  --no-voice   Skip ffmpeg, Piper and whisper.cpp.
`;

export type SetupOptions = { service: boolean; start: boolean; voice: boolean; hostname: string };

export const parseSetupArguments = (args: string[]): SetupOptions | 'help' => {
  const options: SetupOptions = {
    service: false,
    start: true,
    voice: true,
    hostname: DEFAULT_HOSTNAME,
  };

  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];

    if (flag === '--help') return 'help';

    if (flag === '--service') options.service = true;
    else if (flag === '--no-start') options.start = false;
    else if (flag === '--no-voice') options.voice = false;
    else if (flag === '--hostname' && LOCAL_HOSTNAME.test(args[index + 1] ?? ''))
      options.hostname = args[++index] ?? options.hostname;
    else throw new Error(`Unknown or invalid option ${flag}. Use --help.`);
  }

  return options;
};

export const systemdUnit = (repo: string, hostname: string, bun: string) => `[Unit]
Description=Visor backend

[Service]
# The CLI starts the backend as its own process and returns, so the unit stays active after it exits.
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=${repo}
ExecStart="${bun}" ${CLI} start
# LAN HTTPS for a reverse proxy or phones; the backend keeps running if this fails.
ExecStart=-"${bun}" ${CLI} share --hostname ${hostname}
ExecStop="${bun}" ${CLI} stop
TimeoutStartSec=180
TimeoutStopSec=120

[Install]
WantedBy=default.target
`;

// launchd keeps a job's processes only while it runs, so the detached backend needs AbandonProcessGroup.
export const launchAgent = (
  repo: string,
  hostname: string,
  log: string,
  bun: string,
) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LAUNCH_AGENT}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>-c</string>
    <string>"$0" ${CLI} start &amp;&amp; "$0" ${CLI} share --hostname ${hostname}</string>
    <string>${Bun.escapeHTML(bun)}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${Bun.escapeHTML(repo)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>AbandonProcessGroup</key>
  <true/>
  <key>StandardErrorPath</key>
  <string>${Bun.escapeHTML(log)}</string>
</dict>
</plist>
`;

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

  if (missing.length && brew)
    await tryRun(`install ${missing.join(', ')}`, () => $`${brew} install ${missing}`);
  else if (missing.length && process.platform === 'linux' && has('apt-get')) {
    const packages = missing.flatMap((name) => APT_PACKAGES[name] ?? []);

    await tryRun(
      `install ${packages.join(' and ')}`,
      () => $`sudo DEBIAN_FRONTEND=noninteractive apt-get install -y ${packages}`,
    );
  } else if (missing.length) console.log(`  Install Homebrew, then ${missing.join(', ')}.`);

  await installPiper();

  if (!has('whisper-cli'))
    console.log(
      '  Install whisper-cpp with Homebrew, or build whisper-cli from github.com/ggml-org/whisper.cpp, to hear voice messages.',
    );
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

// A proxy like SWAG doesn't check the certificate; phones need one from a CA they trust instead.
const ensureCertificate = async (hostname: string) => {
  const cert = TLS.certificate;
  const key = TLS.privateKey;

  if ((await exists(cert)) && (await exists(key))) return;

  step(`Creating a self-signed certificate for ${hostname}`);
  await mkdir(TLS.folder, { recursive: true, mode: 0o700 });
  await $`openssl req -x509 -newkey rsa:2048 -nodes -days 825 -subj /CN=${hostname} -addext subjectAltName=DNS:${hostname} -addext basicConstraints=critical,CA:FALSE -addext extendedKeyUsage=serverAuth -keyout ${key} -out ${cert}`.quiet();
  await Promise.all([chmod(cert, 0o600), chmod(key, 0o600)]);
};

const installSystemdService = async ({ hostname, start }: SetupOptions) => {
  const unit = join(homedir(), '.config/systemd/user/visor.service');
  const user = userInfo().username;

  await mkdir(dirname(unit), { recursive: true });
  await Bun.write(unit, systemdUnit(APP, hostname, process.execPath));
  await $`systemctl --user daemon-reload`;
  await $`systemctl --user enable visor.service`.quiet();

  // Without lingering, user services stop at logout and don't start at boot.
  if ((await $`loginctl show-user ${user} -p Linger --value`.text()).trim() !== 'yes')
    await $`sudo loginctl enable-linger ${user}`;

  if (start) await $`systemctl --user restart visor.service`;

  console.log(`  Installed ${unit}. Logs: journalctl --user -u visor`);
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

  if (platform !== 'darwin' && platform !== 'linux')
    throw new Error('Setup supports macOS and Linux.');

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

  await ensureCertificate(options.hostname);
  step(platform === 'darwin' ? 'Installing the LaunchAgent' : 'Installing the systemd service');
  await (platform === 'darwin' ? installLaunchAgent(options) : installSystemdService(options));
  console.log('\nDone. Check it with bun run backend:status.');
};

if (import.meta.main) {
  const options = parseSetupArguments(process.argv.slice(2));

  if (options === 'help') console.log(setupHelp);
  else await setup(options);
}
