import { statfs } from 'node:fs/promises';

import { getLogger } from '@logtape/logtape';
import type { BackupMade, BackupResult } from '@visor/shared/backups';
import { knownCommit } from '@visor/shared/build-version';

import { PROFILE_LOCK_STALE_MS, profileHeld } from '@/server/database/owned-store';
import { sharedProfilePaths } from '@/server/database/profile-paths';
import type { Platform } from '@/server/files/entries';
import { configureLogging } from '@/server/logging/logging';

import { type BackupPlace, createBackup, pruneAutomatic } from './backups';
import { backupParts, copySize, piLeftOutNote } from './contents';
import { backupsFolder, piAgentFolder } from './place';
import { restoreFromBackup, restoreSize } from './restore';
import {
  clearPending,
  ensureBackupsFolder,
  type Pending,
  readPending,
  readSettings,
  readState,
  writePending,
  writeState,
} from './state';

const logger = getLogger(['visor', 'backend', 'backups']);

/** A request older than this was for a restart that never came, so it's dropped. */
const PENDING_MS = 10 * 60 * 1000;

/** A backend restarting into this one may still be letting go of the lock for this long. */
const LOCK_WAIT_MS = PROFILE_LOCK_STALE_MS + 2000;

const LOCK_CHECK_MS = 500;

const GB = 1024 ** 3;

export type StartupBackups = {
  home: string;
  platform: Platform;
  now: () => Date;
  /** The build starting, like `0.1.0 (abc123def)` or a checkout's commit. */
  build: string;
  /** Pi's agent folder, looked up only when there's something to do. */
  agent?: () => Promise<string>;
  /** Whether a live backend holds the profile, so nothing here may touch it. */
  profileHeld?: () => Promise<boolean>;
  /** Free bytes on the volume that holds `folder`. */
  freeBytes?: (folder: string) => Promise<number>;
  sleep?: (ms: number) => Promise<void>;
};

type Work = { place: BackupPlace; options: StartupBackups };

type Outcome = Pick<BackupResult, 'outcome' | 'message'>;

const knownBuild = (build: string | undefined) => (knownCommit(build) ? build : undefined);

const volumeFree = async (folder: string) => {
  const { bavail, bsize } = await statfs(folder);

  return bavail * bsize;
};

/**
 * Why copying `bytes` into the backups folder's volume would leave too little disk, if it would.
 * Clones on a Mac cost almost nothing until files change; elsewhere a copy may be whole.
 */
const tooLittleRoom = async ({ place, options }: Work, bytes: () => Promise<number>) => {
  await ensureBackupsFolder(place.home);

  const free = await (options.freeBytes ?? volumeFree)(backupsFolder(place.home));

  if (place.platform === 'darwin') return free < GB ? 'Under 1 GB of disk is free.' : undefined;

  return free - (await bytes()) < 2 * GB ? 'It would leave under 2 GB of disk free.' : undefined;
};

const withPiNote = (message: string, place: BackupPlace, left: boolean) =>
  left ? `${message} ${piLeftOutNote(place)}` : message;

const backUp = async (work: Work, made: BackupMade): Promise<Outcome> => {
  const { place } = work;
  const short = await tooLittleRoom(work, () => copySize(backupParts(place), (part) => part.live));

  if (short) return { outcome: 'skipped', message: short };

  const backup = await createBackup(place, made, knownBuild(work.options.build));

  if (made === 'update') await pruneAutomatic(place.home, readSettings(place.home).keep);

  return {
    outcome: 'done',
    message: withPiNote(`Backed up as ${backup.name}.`, place, backup.piLeftOut),
  };
};

const restore = async (work: Work, name: string): Promise<Outcome> => {
  const { place } = work;
  const short = await tooLittleRoom(work, () => restoreSize(place, name));

  if (short) return { outcome: 'skipped', message: short };

  const restored = await restoreFromBackup(place, name);

  return {
    outcome: 'done',
    message: withPiNote(
      `Restored ${name}. What it replaced is in ${restored.replaced}.`,
      place,
      restored.piLeftOut,
    ),
  };
};

/** Runs one action, never throwing: what happened, or why it didn't. */
const attempt = async (
  { place }: Work,
  action: BackupResult['action'],
  run: () => Promise<Outcome>,
): Promise<BackupResult> => {
  const at = place.now().toISOString();

  try {
    return { action, at, ...(await run()) };
  } catch (error) {
    return {
      action,
      at,
      outcome: 'failed',
      message: error instanceof Error ? error.message : String(error),
    };
  }
};

// Taken off disk before anything acts on it, so a request that fails can't run at every start.
const takePending = async ({ home, now }: StartupBackups) => {
  const pending = readPending(home);

  await clearPending(home);

  if (!pending) return undefined;

  const age = now().getTime() - Date.parse(pending.at);

  return age >= 0 && age <= PENDING_MS ? pending : undefined;
};

const isUpdate = ({ build, home }: StartupBackups, last: string | undefined) => {
  const now = knownBuild(build);

  return Boolean(now && knownBuild(last) && now !== last && readSettings(home).beforeUpdates);
};

/** Waits out a backend that's still letting go of the profile, as one restarting into this does. */
const profileFree = async ({ home, profileHeld: held, sleep = Bun.sleep }: StartupBackups) => {
  const check = held ?? (() => profileHeld(sharedProfilePaths(home).database));

  for (let waited = 0; waited < LOCK_WAIT_MS; waited += LOCK_CHECK_MS) {
    if (!(await check())) return true;

    await sleep(LOCK_CHECK_MS);
  }

  return !(await check());
};

const report = async (result: BackupResult) => {
  await configureLogging();

  if (result.outcome === 'done') logger.info('Visor {action}: {message}', { ...result });
  else logger.warning('Visor {action} {outcome}: {message}', { ...result });
};

const runAll = async (work: Work, pending: Pending | undefined, update: boolean) => {
  const results: BackupResult[] = [];

  if (pending?.action === 'restore')
    results.push(await attempt(work, 'restore', () => restore(work, pending.name)));

  if (pending?.action === 'backup')
    results.push(await attempt(work, 'backup', () => backUp(work, 'manual')));

  // A backup the owner asked for stands in for the one before an update.
  const backedUp = pending?.action === 'backup' && results[0]?.outcome === 'done';

  if (update && !backedUp)
    results.push(await attempt(work, 'backup', () => backUp(work, 'update')));

  return results;
};

// Another backend still holds the profile: the request waits for the next start, and so does the
// build, so the backup before this update is tried again then.
const putOff = async (options: StartupBackups, pending: Pending | undefined) => {
  if (pending) await writePending(options.home, pending);

  return {
    action: pending?.action ?? 'backup',
    outcome: 'skipped',
    at: options.now().toISOString(),
    message: 'Another Visor still has the profile open.',
  } satisfies BackupResult;
};

/**
 * What the start does with backups before anything opens the profile: the backup or restore the
 * running backend asked for, then a backup when this start runs a new build. Never throws, and
 * records how each went, and the build, in `~/.visor-backups/state.json`.
 */
export const backUpAtStart = async (options: StartupBackups) => {
  try {
    const state = readState(options.home);
    const pending = await takePending(options);
    const update = isUpdate(options, state.build);
    const build = knownBuild(options.build) ?? state.build;

    if (!pending && !update) {
      if (build !== state.build) await writeState(options.home, { ...state, build });

      return;
    }

    if (!(await profileFree(options))) {
      const last = await putOff(options, pending);

      await report(last);
      await writeState(options.home, { ...state, last });

      return;
    }

    const agent = await (options.agent ?? piAgentFolder)();
    const results = await runAll({ options, place: { ...options, agent } }, pending, update);

    for (const result of results) await report(result);

    const last = results.findLast((result) => result.outcome !== 'done') ?? results.at(-1);

    await writeState(options.home, { ...(build ? { build } : {}), ...(last ? { last } : {}) });
  } catch (error) {
    await configureLogging();
    logger.error('Visor could not check its backups: {reason}', {
      reason: error instanceof Error ? error.message : String(error),
    });
  }
};
