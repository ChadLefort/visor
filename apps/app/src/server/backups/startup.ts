import { statfs } from 'node:fs/promises';

import { getLogger } from '@logtape/logtape';
import { knownCommit } from '@visor/shared/build/build-version';
import type { BackupMade, BackupResult } from '@visor/shared/profile/backups';
import { backupsDirectory } from '@visor/shared/profile/profile-directories.node';
import type { Platform } from '@visor/shared/profile/profile-files.node';

import { PROFILE_LOCK_STALE_MS, profileHeld } from '~/server/database/owned-store';
import { sharedProfilePaths } from '~/server/database/profile-paths';
import { configureLogging } from '~/server/logging/logging';

import { createBackup, pruneAutomatic, removeUnfinished } from './backups';
import type { BackupPlace } from './backups';
import { backupParts, copySize, piLeftOutNote } from './contents';
import { piAgentDirectory } from './place';
import { restoreFromBackup, restoreSize } from './restore';
import {
  clearPending,
  ensureBackupsDirectory,
  readPending,
  readSettings,
  readState,
  writePending,
  writeState,
} from './state';
import type { Pending } from './state';

const logger = getLogger(['visor', 'backend', 'backups']);

/** A backend restarting into this one may still be letting go of the lock for this long. */
const LOCK_WAIT_MS = PROFILE_LOCK_STALE_MS + 2000;

const LOCK_CHECK_MS = 500;

const GB = 1024 ** 3;

export type StartupBackups = {
  home: string;
  platform: Platform;
  now: () => Date;
  build: string;
  agent?: () => Promise<string>;
  profileHeld?: () => Promise<boolean>;
  freeBytes?: (directory: string) => Promise<number>;
  sleep?: (ms: number) => Promise<void>;
};

type Work = { place: BackupPlace; options: StartupBackups };

type Outcome = Pick<BackupResult, 'outcome' | 'message'>;

const knownBuild = (build: string | undefined) => (knownCommit(build) ? build : undefined);

const volumeFree = async (directory: string) => {
  const { bavail, bsize } = await statfs(directory);

  return bavail * bsize;
};

// oxlint-disable-next-line visor/comments
/**
 * Why copying `bytes` into the backups directory's volume would leave too little disk, if it would.
 * Clones on a Mac cost almost nothing until files change; elsewhere a copy may be whole.
 */
const tooLittleRoom = async ({ place, options }: Work, bytes: () => Promise<number>) => {
  await ensureBackupsDirectory(place.home);

  const free = await (options.freeBytes ?? volumeFree)(backupsDirectory(place.home));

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
  const pending = readPending(home, now());

  await clearPending(home);

  return pending;
};

const isUpdate = ({ build, home }: StartupBackups, last: string | undefined) => {
  const now = knownCommit(build);
  const before = knownCommit(last);

  return Boolean(now && before && now !== before && readSettings(home).beforeUpdates);
};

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

  if (pending?.action === 'restore') {
    results.push(await attempt(work, 'restore', () => restore(work, pending.name)));
  }

  if (pending?.action === 'backup') {
    results.push(await attempt(work, 'backup', () => backUp(work, 'manual')));
  }

  const backedUp = pending?.action === 'backup' && results[0]?.outcome === 'done';

  if (update && !backedUp) {
    results.push(await attempt(work, 'backup', () => backUp(work, 'update')));
  }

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

export const backUpAtStart = async (options: StartupBackups) => {
  try {
    const state = readState(options.home);
    const pending = await takePending(options);

    await removeUnfinished(options.home);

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

    const agent = await (options.agent ?? piAgentDirectory)();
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
