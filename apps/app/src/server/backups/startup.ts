import { rm, statfs } from 'node:fs/promises';
import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import type { BackupMade, BackupResult } from '@visor/shared/backups';
import lockfile from 'proper-lockfile';

import { configureLogging } from '@/server/logging/logging';

import { type BackupPlace, createBackup, pruneBackups } from './backups';
import { backupEstimate } from './contents';
import { VISOR_PROFILE } from './folders';
import { restoreFromBackup } from './restore';
import {
  type Pending,
  pendingFile,
  readPending,
  readSettings,
  readState,
  writeState,
} from './state';

const logger = getLogger(['visor', 'backend', 'backups']);

/** A request older than this was for a start that never came, so it's dropped. */
const PENDING_MS = 10 * 60 * 1000;

const GB = 1024 ** 3;

export type StartupBackups = Omit<BackupPlace, 'agent'> & {
  /** Pi's agent folder, looked up only when there's something to do. */
  agent: () => Promise<string>;
  /** The build starting, like `0.1.0 (abc123def)`, or 'from source' or 'unrecorded'. */
  build: string;
  /** Whether a live backend holds the profile, so nothing here may touch it. */
  profileHeld?: () => Promise<boolean>;
  /** Free bytes on the backups folder's volume. */
  freeBytes?: (folder: string) => Promise<number>;
};

type Work = { place: BackupPlace; options: StartupBackups };

const knownBuild = (build: string | undefined) =>
  build && build !== 'from source' && build !== 'unrecorded' ? build : undefined;

// The owned store's lock, as a live backend keeps it fresh: the narrowest check that it's open.
const profileHeldByLock = (home: string) => () =>
  lockfile.check(join(home, VISOR_PROFILE, 'state.sqlite'), { realpath: false, stale: 10_000 });

const volumeFree = async (folder: string) => {
  const { bavail, bsize } = await statfs(folder);

  return bavail * bsize;
};

/**
 * Why a backup made now would leave too little disk, if it would. Clones on a Mac cost almost
 * nothing until files change; elsewhere a copy may be whole.
 */
const tooLittleRoom = async ({ place, options }: Work) => {
  const free = await (options.freeBytes ?? volumeFree)(place.home);

  if (place.platform === 'darwin')
    return free < GB ? 'Skipped: under 1 GB of disk is free.' : undefined;

  const left = free - (await backupEstimate(place));

  return left < 2 * GB ? 'Skipped: a backup would leave under 2 GB of disk free.' : undefined;
};

const backUp = async (work: Work, made: BackupMade) => {
  const short = await tooLittleRoom(work);

  if (short) return short;

  const { home } = work.place;
  const { name } = await createBackup(work.place, made, knownBuild(work.options.build));

  // Only automatic ones are pruned; the owner's own stay until the owner deletes them.
  if (made === 'update') await pruneBackups(home, readSettings(home).keep, 'update');

  return `Backed up as ${name}.`;
};

const restore = async ({ place }: Work, name: string) => {
  const { replaced } = await restoreFromBackup(place, name);

  return `Restored ${name}. What it replaced is in ${replaced}.`;
};

/** Runs one action, never throwing: what happened, or why it didn't, as a result to record. */
const attempt = async (
  { place, options }: Work,
  action: BackupResult['action'],
  run: () => Promise<string>,
): Promise<BackupResult> => {
  const at = place.now().toISOString();

  try {
    if (await (options.profileHeld ?? profileHeldByLock(place.home))())
      return { action, ok: false, at, message: 'Skipped: another Visor has the profile open.' };

    const message = await run();

    return { action, ok: !message.startsWith('Skipped'), at, message };
  } catch (error) {
    return {
      action,
      ok: false,
      at,
      message: error instanceof Error ? error.message : String(error),
    };
  }
};

// Taken off disk before anything acts on it, so a request that fails can't run at every start.
const takePending = async ({ home, now }: StartupBackups) => {
  const pending = readPending(home);

  await rm(pendingFile(home), { force: true });

  if (!pending) return undefined;

  const age = now().getTime() - Date.parse(pending.at);

  return age >= 0 && age <= PENDING_MS ? pending : undefined;
};

const runPending = (work: Work, pending: Pending) =>
  pending.action === 'restore'
    ? attempt(work, 'restore', () => restore(work, pending.name))
    : attempt(work, 'backup', () => backUp(work, 'manual'));

/** Whether this start runs a new build the owner wants a backup before: both known, and differ. */
const isUpdate = ({ build, home }: StartupBackups, last: string | undefined) => {
  const now = knownBuild(build);

  return Boolean(now && knownBuild(last) && now !== last && readSettings(home).beforeUpdates);
};

const report = async (result: BackupResult) => {
  await configureLogging();

  if (result.ok) logger.info('Visor {action}: {message}', { ...result });
  else logger.warning('Visor {action} did not happen: {message}', { ...result });
};

const run = async (options: StartupBackups, pending: Pending | undefined, update: boolean) => {
  if (!pending && !update) return [];

  const work = { options, place: { ...options, agent: await options.agent() } };
  const results: BackupResult[] = [];

  if (pending) results.push(await runPending(work, pending));

  if (update) results.push(await attempt(work, 'backup', () => backUp(work, 'update')));

  for (const result of results) await report(result);

  return results;
};

/**
 * What the start does with backups before anything opens the profile: the backup or restore the
 * running backend asked for, then a backup when this start runs a new build. Never throws, and
 * records how each went, and the build, in `~/.visor-backups/state.json`.
 */
export const backUpAtStart = async (options: StartupBackups) => {
  try {
    const state = readState(options.home);
    const results = await run(options, await takePending(options), isUpdate(options, state.build));
    const last = results.findLast((result) => !result.ok) ?? results.at(-1) ?? state.last;
    const build = knownBuild(options.build) ?? state.build;

    if (results.length || build !== state.build)
      await writeState(options.home, { ...(build ? { build } : {}), ...(last ? { last } : {}) });
  } catch (error) {
    await configureLogging();
    logger.error('Visor could not check its backups: {reason}', {
      reason: error instanceof Error ? error.message : String(error),
    });
  }
};
