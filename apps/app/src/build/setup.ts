import { access, chmod, mkdir, realpath } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { $ } from 'bun';

import { sharedProfilePaths } from '../server/database/profile-paths';
import { which } from '../server/processes/search-path';
import { parseSetupArguments, setupHelp } from './setup-arguments';
import type { SetupOptions } from './setup-arguments';
import {
  BACKEND_CLI,
  LAUNCH_AGENT,
  launchAgent,
  SYSTEMD_SERVICE,
  systemdUnit,
  systemdUnitPath,
} from './setup-service';

const REPO = resolve(import.meta.dir, '../../../..');
const APP = join(REPO, 'apps/app');
const PROFILE = sharedProfilePaths();

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

const step = (label: string) => console.log(`\n• ${label}`);

const has = (name: string) => Boolean(which(name));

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

  const brew = which('brew');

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

// A profile copied from another machine has no working device key here, so local sign-in is refused.
const enrollCopiedProfile = async (database: string) => {
  // Imported here because setup installs the packages it needs.
  const [{ sharedDeviceCredential }, { trustsThisDevice }, { lazyOsIdentity }, canonical] =
    await Promise.all([
      import('../server/auth/profiles/shared-profile'),
      import('../server/auth/profiles/device-trust'),
      import('../server/auth/os-identity'),
      realpath(database),
    ]);

  const credential = sharedDeviceCredential(canonical);

  if (await trustsThisDevice(canonical, { credential, identity: lazyOsIdentity() })) return;

  console.log("  Copied profile: trust this machine as the owner's device.");
  // Enrollment needs the database to itself.
  await $`${process.execPath} ${BACKEND_CLI} stop`.cwd(APP);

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
