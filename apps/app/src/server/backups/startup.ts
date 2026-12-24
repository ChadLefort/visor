import { statfs } from 'node:fs/promises';
import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { knownCommit } from '@visor/shared/build/build-version';
import { PROFILE_DATABASE } from '@visor/shared/build/desktop-runtime';
import type { BackupMade, BackupResult } from '@visor/shared/profile/backups';
import { backupsDirectory } from '@visor/shared/profile/profile-directories.node';
import type { Platform } from '@visor/shared/profile/profile-files.node';
import { VISOR_PROFILE } from '@visor/shared/profile/profile-layout';

import { PROFILE_LOCK_STALE_MS, profileHeld } from '~/server/database/profile-lock';
import { sharedProfilePaths } from '~/server/database/profile-paths';
import { inspectStorageFormat } from '~/server/database/storage-format';
import type { StorageFormat } from '~/server/database/storage-format';
import { configureLogging } from '~/server/logging/logging';

import {
  backupNames,
  createBackup,
  readBackups,
  removeStagedBackups,
  removeUnfinished,
  stagePruneAutomatic,
} from './backups';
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
  retainedMissedUpgrade,
  writePending,
  writeState,
} from './state';
import type { BackupState, Pending, PinnedUpgrade } from './state';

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
  freeBytes?: (directory: string) => Promise<number>;
  sleep?: (ms: number) => Promise<void>;
};

type Work = { place: BackupPlace; options: StartupBackups };

type Outcome = Pick<BackupResult, 'outcome' | 'message'> & { backupName?: string };

export type StartupBackupOutcome = {
  format?: StorageFormat;
  finishPrune?: () => Promise<void>;
};

type RecordedResult = { result: BackupResult; upgrade?: boolean; backupName?: string };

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

const backUp = async (work: Work, made: BackupMade, stagedPrunes: string[]): Promise<Outcome> => {
  const { place } = work;
  const short = await tooLittleRoom(work, () => copySize(backupParts(place), (part) => part.live));

  if (short) return { outcome: 'skipped', message: short };

  const backup = await createBackup(place, made, knownBuild(work.options.build));

  if (made === 'update') {
    stagedPrunes.push(...(await stagePruneAutomatic(place.home, readSettings(place.home).keep)));
  }

  return {
    outcome: 'done',
    message: withPiNote(`Backed up as ${backup.name}.`, place, backup.piLeftOut),
    backupName: backup.name,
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
): Promise<{ result: BackupResult; backupName?: string }> => {
  const at = place.now().toISOString();

  try {
    const { outcome, message, backupName } = await run();

    return {
      result: { action, at, outcome, message },
      ...(backupName ? { backupName } : {}),
    };
  } catch (error) {
    return {
      result: {
        action,
        at,
        outcome: 'failed',
        message: error instanceof Error ? error.message : String(error),
      },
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

const profileFree = async ({ home, sleep = Bun.sleep }: StartupBackups) => {
  const check = () => profileHeld(sharedProfilePaths(home).database);

  for (let waited = 0; waited < LOCK_WAIT_MS; waited += LOCK_CHECK_MS) {
    if (!(await check())) return true;

    await sleep(LOCK_CHECK_MS);
  }

  return !(await check());
};

const report = async ({ result, upgrade }: RecordedResult) => {
  await configureLogging();

  if (upgrade && result.outcome !== 'done') {
    logger.warning(
      'Visor could not save a backup before the data upgrade ({outcome}): {message} Continuing with the upgrade.',
      { ...result },
    );

    return;
  }

  if (result.outcome === 'done') logger.info('Visor {action}: {message}', { ...result });
  else logger.warning('Visor {action} {outcome}: {message}', { ...result });
};

const inspectProfileFormat = async (database: string) => {
  const format = inspectStorageFormat(database);

  if (format.status === 'unreadable') {
    await configureLogging();
    logger.warning('Could not inspect storage format at {database}: {reason}', {
      database,
      reason: format.reason,
    });
  }

  return format;
};

const composeState = (
  build: string | undefined,
  last: BackupResult | undefined,
  missedUpgradeBackup: BackupResult | undefined,
  pinnedUpgrade: PinnedUpgrade | undefined,
): BackupState => ({
  ...(build ? { build } : {}),
  ...(last ? { last } : {}),
  ...(missedUpgradeBackup ? { missedUpgradeBackup } : {}),
  ...(pinnedUpgrade ? { pinnedUpgrade } : {}),
});

const backupAt = async (home: string, name: string) =>
  (await readBackups(home)).find((item) => item.name === name)?.at;

const hasPinnedUpgrade = async (home: string, pinned: PinnedUpgrade | undefined, build: string) =>
  Boolean(
    pinned &&
    knownCommit(pinned.build) === knownCommit(build) &&
    (await backupNames(home)).includes(pinned.name),
  );

export const newestCompatibleUpgradeBackup = async (home: string) => {
  for (const backup of (await readBackups(home)).toReversed()) {
    if (backup.made !== 'upgrade') continue;

    const database = join(backupsDirectory(home), backup.name, VISOR_PROFILE, PROFILE_DATABASE);
    const { status } = inspectStorageFormat(database);

    if (status === 'current' || status === 'upgrade') return backup;
  }

  return undefined;
};

const runAll = async (
  work: Work,
  pending: Pending | undefined,
  update: boolean,
  initialFormat: StorageFormat,
  state: BackupState,
  onUpgradeChange: (upgrade: boolean) => void,
) => {
  const entries: RecordedResult[] = [];
  const stagedPrunes: string[] = [];
  let missedUpgradeBackup = state.missedUpgradeBackup;
  let pinnedUpgrade = state.pinnedUpgrade;
  let format = initialFormat;

  if (pending?.action === 'restore') {
    const restoredAt = await backupAt(work.options.home, pending.name);
    const { result } = await attempt(work, 'restore', () => restore(work, pending.name));

    entries.push({ result });

    if (result.outcome === 'done') {
      missedUpgradeBackup = retainedMissedUpgrade(missedUpgradeBackup, restoredAt);
      pinnedUpgrade = undefined;
    }

    format = await inspectProfileFormat(sharedProfilePaths(work.options.home).database);
  }

  const alreadyPinned =
    format.status === 'upgrade' &&
    (await hasPinnedUpgrade(work.options.home, pinnedUpgrade, work.options.build));

  const upgrade = format.status === 'upgrade' && !alreadyPinned;

  onUpgradeChange(upgrade);

  if (format.status === 'current' || format.status === 'fresh') pinnedUpgrade = undefined;

  const requestedBackup = pending?.action === 'backup';
  const automaticBackup = format.status !== 'newer' && !alreadyPinned && (upgrade || update);

  if (requestedBackup || automaticBackup) {
    const made: BackupMade = upgrade ? 'upgrade' : requestedBackup ? 'manual' : 'update';

    const { result, backupName } = await attempt(work, 'backup', () =>
      backUp(work, made, stagedPrunes),
    );

    entries.push({ result, upgrade, backupName });

    if (upgrade) {
      const build = knownBuild(work.options.build);

      missedUpgradeBackup = result.outcome === 'done' ? undefined : result;
      pinnedUpgrade =
        result.outcome === 'done' && backupName
          ? { name: backupName, ...(build ? { build } : {}) }
          : undefined;
    }
  }

  return { entries, format, missedUpgradeBackup, pinnedUpgrade, stagedPrunes };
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

const recordMissedUpgradeBackup = async (
  home: string,
  reason: string,
  now: () => Date = () => new Date(),
) => {
  const missed: BackupResult = {
    action: 'backup',
    outcome: 'failed',
    at: now().toISOString(),
    message: reason,
  };

  await report({ result: missed, upgrade: true });

  const current = readState(home);

  await writeState(home, composeState(current.build, missed, missed, current.pinnedUpgrade)).catch(
    () => {},
  );
};

export const ensureUpgradeBackupTracked = async (
  home: string,
  build: string,
  startedAt: number,
  now: () => Date = () => new Date(),
) => {
  const current = readState(home);

  if (await hasPinnedUpgrade(home, current.pinnedUpgrade, build).catch(() => false)) return;

  const missedAt = current.missedUpgradeBackup
    ? Date.parse(current.missedUpgradeBackup.at)
    : Number.NaN;

  if (Number.isFinite(missedAt) && missedAt >= startedAt) return;

  await recordMissedUpgradeBackup(home, 'Visor could not check backups before upgrading.', now);
};

const handleStartupError = async (
  options: StartupBackups,
  upgradeNeeded: boolean,
  error: unknown,
) => {
  const reason = error instanceof Error ? error.message : String(error);
  let needsWarning = upgradeNeeded;

  if (!needsWarning) {
    const format = inspectStorageFormat(sharedProfilePaths(options.home).database);

    if (format.status === 'upgrade') {
      const current = readState(options.home);

      needsWarning = !(await hasPinnedUpgrade(
        options.home,
        current.pinnedUpgrade,
        options.build,
      ).catch(() => false));
    }
  }

  if (needsWarning) {
    await recordMissedUpgradeBackup(options.home, reason, options.now);

    return;
  }

  await configureLogging();
  logger.error('Visor could not check its backups: {reason}', { reason });
};

export const backUpAtStart = async (options: StartupBackups): Promise<StartupBackupOutcome> => {
  let upgradeNeeded = false;

  try {
    const state = readState(options.home);
    const pending = await takePending(options);

    await removeUnfinished(options.home);

    const initialFormat = await inspectProfileFormat(sharedProfilePaths(options.home).database);

    if (!pending && initialFormat.status === 'newer') return { format: initialFormat };

    const alreadyPinned =
      initialFormat.status === 'upgrade' &&
      (await hasPinnedUpgrade(options.home, state.pinnedUpgrade, options.build));

    const update = isUpdate(options, state.build);
    const build = knownBuild(options.build) ?? state.build;

    upgradeNeeded = initialFormat.status === 'upgrade' && !alreadyPinned;

    if (!pending && (alreadyPinned || (!update && !upgradeNeeded))) {
      const nextPinned =
        initialFormat.status === 'current' || initialFormat.status === 'fresh'
          ? undefined
          : state.pinnedUpgrade;

      if (build !== state.build || nextPinned !== state.pinnedUpgrade) {
        await writeState(
          options.home,
          composeState(build, state.last, state.missedUpgradeBackup, nextPinned),
        );
      }

      return { format: initialFormat };
    }

    if (!(await profileFree(options))) {
      const last = await putOff(options, pending);

      await report({ result: last, upgrade: upgradeNeeded });
      await writeState(
        options.home,
        composeState(
          state.build,
          last,
          upgradeNeeded ? last : state.missedUpgradeBackup,
          state.pinnedUpgrade,
        ),
      );

      return { format: initialFormat };
    }

    const agent = await (options.agent ?? piAgentDirectory)();

    const { entries, format, missedUpgradeBackup, pinnedUpgrade, stagedPrunes } = await runAll(
      { options, place: { ...options, agent } },
      pending,
      update,
      initialFormat,
      state,
      (upgrade) => {
        upgradeNeeded = upgrade;
      },
    );

    for (const entry of entries) await report(entry);

    const results = entries.map(({ result }) => result);
    const last = results.findLast((result) => result.outcome !== 'done') ?? results.at(-1);
    const nextBuild = format.status === 'newer' ? state.build : build;

    await writeState(
      options.home,
      composeState(nextBuild, last, missedUpgradeBackup, pinnedUpgrade),
    );

    return {
      format,
      ...(stagedPrunes.length
        ? { finishPrune: () => removeStagedBackups(options.home, stagedPrunes) }
        : {}),
    };
  } catch (error) {
    await handleStartupError(options, upgradeNeeded, error);

    return {};
  }
};
