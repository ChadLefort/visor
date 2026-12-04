import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import {
  BACKUP_NAME,
  BackupResultSchema,
  BackupSettingsSchema,
  DEFAULT_BACKUP_SETTINGS,
} from '@visor/shared/profile/backups';
import type { BackupResult, BackupSettings } from '@visor/shared/profile/backups';
import { backupsDirectory } from '@visor/shared/profile/profile-directories.node';
import { isDirectory, makePrivateDirectory } from '@visor/shared/profile/profile-files.node';
import * as z from 'zod/mini';

import { readRecord, writeRecord } from './records';

const PendingSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('backup'), at: z.iso.datetime({ offset: true }) }),
  z.object({
    action: z.literal('restore'),
    name: z.string().check(z.regex(BACKUP_NAME)),
    at: z.iso.datetime({ offset: true }),
  }),
]);

export type Pending = z.infer<typeof PendingSchema>;

const PinnedUpgradeSchema = z.object({
  name: z.string().check(z.regex(BACKUP_NAME)),
  build: z.optional(z.string().check(z.maxLength(200))),
});

export type PinnedUpgrade = z.infer<typeof PinnedUpgradeSchema>;

const StateSchema = z.object({
  build: z.optional(z.string().check(z.maxLength(200))),
  last: z.optional(BackupResultSchema),
  missedUpgradeBackup: z.optional(BackupResultSchema),
  pinnedUpgrade: z.optional(PinnedUpgradeSchema),
});

export type BackupState = z.infer<typeof StateSchema>;

const fileIn = (home: string, name: string) => join(backupsDirectory(home), name);

export const ensureBackupsDirectory = async (home: string) => {
  if (!(await isDirectory(backupsDirectory(home)))) {
    await makePrivateDirectory(backupsDirectory(home));
  }
};

const pendingFile = (home: string) => fileIn(home, 'pending.json');

/** A request older than this was for a restart that never came, so it no longer counts. */
const PENDING_MS = 10 * 60 * 1000;

export const readPending = (home: string, now: Date) => {
  const pending = readRecord(pendingFile(home), PendingSchema);
  const age = pending ? now.getTime() - Date.parse(pending.at) : -1;

  return pending && age >= 0 && age <= PENDING_MS ? pending : undefined;
};

export const writePending = async (home: string, pending: Pending) => {
  await ensureBackupsDirectory(home);
  await writeRecord(pendingFile(home), pending);
};

export const clearPending = (home: string) => rm(pendingFile(home), { force: true });

export const readState = (home: string): BackupState =>
  readRecord(fileIn(home, 'state.json'), StateSchema) ?? {};

export const writeState = async (home: string, state: BackupState) => {
  await ensureBackupsDirectory(home);
  await writeRecord(fileIn(home, 'state.json'), state);
};

export const retainedMissedUpgrade = (
  missed: BackupResult | undefined,
  restoredAt: string | undefined,
) => {
  if (!missed || !restoredAt) return missed;

  const restoredMs = Date.parse(restoredAt);
  const missedMs = Date.parse(missed.at);

  return Number.isFinite(restoredMs) && Number.isFinite(missedMs) && restoredMs <= missedMs
    ? undefined
    : missed;
};

export const clearPinnedUpgrade = async (home: string) => {
  const state = readState(home);

  if (!state.pinnedUpgrade) return;

  const { pinnedUpgrade: _cleared, ...rest } = state;

  await writeState(home, rest);
};

export const clearAfterRestore = async (home: string, restoredAt: string | undefined) => {
  const state = readState(home);
  const missed = retainedMissedUpgrade(state.missedUpgradeBackup, restoredAt);

  if (missed === state.missedUpgradeBackup && !state.pinnedUpgrade) return;

  const { missedUpgradeBackup: _missed, pinnedUpgrade: _pinned, ...rest } = state;

  await writeState(home, { ...rest, ...(missed ? { missedUpgradeBackup: missed } : {}) });
};

export const readSettings = (home: string): BackupSettings =>
  readRecord(fileIn(home, 'settings.json'), BackupSettingsSchema) ?? DEFAULT_BACKUP_SETTINGS;

export const writeSettings = async (home: string, settings: BackupSettings) => {
  await ensureBackupsDirectory(home);
  await writeRecord(fileIn(home, 'settings.json'), settings);
};
