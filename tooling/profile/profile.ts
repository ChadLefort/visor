// Backs up Visor's profile and tries Visor as a fresh user. Run `bun run profile` for its commands.
import { realpath, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

import type { Platform } from '@visor/shared/profile-files.node';
import { BACKUPS_FOLDER, PI_AGENT, REPLACED, VISOR_PROFILE } from '@visor/shared/profile-layout';

import { ROOT } from '../repo';
import { backup, listBackups, prune, restoreBackup } from './backups';
import { PRACTICE_VISOR, type Profile } from './files';
import { restore, stash, status } from './fresh';
import { backendListening, spawnRun, visorControl } from './visor';

const HELP = `Usage: bun run profile <command> [--practice]

  fresh stash --no-pi    Set Visor's and Pi's files aside and take pi off the PATH:
                         a machine that has never seen either.
  fresh stash --with-pi  Set them aside, then leave a plain Pi with only your sign-ins
                         (auth.json) and custom models (models.json).
  fresh restore          Put everything back. What the trial made is kept, never deleted.
  fresh status           Say what is stashed.
  backup                 Copy ~/${VISOR_PROFILE} and what Visor uses of ~/${PI_AGENT}
                         into ~/${BACKUPS_FOLDER}.
  backups                List backups with their sizes.
  restore <name>         Put a backup in place. What it replaces is kept in ${REPLACED}<time>.
  prune --keep <count>   Delete all but the newest <count> backups.

  --practice             Work on a pretend HOME: Visor isn't stopped and nothing outside
                         HOME is touched. HOME must not be your real home.

Visor is stopped politely first (the app quit, the service or backend asked to stop), and
started again afterwards when the command stopped it. Nothing is killed.`;

type Command = (profile: Profile) => Promise<unknown>;

/** The command `args` name, or nothing when they name none. */
export const parseCommand = (args: string[]): Command | undefined => {
  const [first, second, third, ...rest] = args;

  if (first === 'fresh' && rest.length === 0) {
    if (second === 'stash' && (third === '--no-pi' || third === '--with-pi'))
      return (profile) => stash(profile, third === '--no-pi' ? 'no-pi' : 'with-pi');

    if (third !== undefined) return undefined;

    if (second === 'restore') return restore;

    if (second === 'status') return status;

    return undefined;
  }

  if (args.length === 1 && first === 'backup') return backup;

  if (args.length === 1 && first === 'backups') return listBackups;

  if (args.length === 2 && first === 'restore' && second)
    return (profile) => restoreBackup(profile, second);

  if (args.length === 3 && first === 'prune' && second === '--keep' && /^\d+$/.test(third ?? ''))
    return (profile) => prune(profile, Number(third));

  return undefined;
};

// From the OS account rather than HOME, which is what's being checked.
const accountHome = (platform: Platform) => {
  const uid = String(process.getuid?.());

  const { exitCode, stdout } = Bun.spawnSync(
    platform === 'darwin'
      ? ['/usr/bin/dscacheutil', '-q', 'user', '-a', 'uid', uid]
      : ['/usr/bin/getent', 'passwd', uid],
    { stdout: 'pipe', stderr: 'ignore', env: { LC_ALL: 'C' } },
  );

  const output = stdout.toString();

  const home =
    platform === 'darwin' ? /^dir: (.+)$/m.exec(output)?.[1] : output.trim().split(':')[5];

  if (exitCode !== 0 || !home || !isAbsolute(home))
    throw new Error("Couldn't look up your account's home.");

  return realpath(home);
};

const platformOf = (name: string): Platform => {
  if (name === 'darwin' || name === 'linux') return name;

  throw new Error('This runs on macOS and Linux only.');
};

const checkedHome = async (platform: Platform, home: string | undefined, practice: boolean) => {
  if (process.getuid?.() === 0) throw new Error("Don't run this as root.");

  if (
    !home ||
    !isAbsolute(home) ||
    home === '/' ||
    !(await stat(home).catch(() => undefined))?.isDirectory()
  )
    throw new Error("HOME isn't a folder.");

  const own = (await realpath(home)) === (await accountHome(platform));

  if (practice && own) throw new Error('A practice run needs HOME pointed at a pretend folder.');

  if (!practice && !own)
    throw new Error("HOME isn't your account's home. Use --practice to try this on a pretend one.");

  return home;
};

const main = async (argv: string[]) => {
  const practice = argv.includes('--practice');
  const command = parseCommand(argv.filter((arg) => arg !== '--practice'));

  if (!command) {
    console.log(HELP);
    process.exitCode = argv.length ? 2 : 0;

    return;
  }

  const platform = platformOf(process.platform);
  const home = await checkedHome(platform, process.env.HOME, practice);
  const say = (line: string) => console.log(line);

  const visor = practice
    ? PRACTICE_VISOR
    : visorControl({
        platform,
        home,
        checkout: ROOT,
        run: spawnRun,
        listening: backendListening,
        tick: () => Bun.sleep(1000),
        say,
      });

  await command({
    home,
    platform,
    path: process.env.PATH ?? '',
    practice,
    visor,
    now: () => new Date(),
    say,
  });
};

if (import.meta.main) {
  await main(Bun.argv.slice(2)).catch((error: unknown) => {
    console.error(`profile: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
