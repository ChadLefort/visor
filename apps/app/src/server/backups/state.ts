import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import {
  BACKUP_NAME,
  BackupResultSchema,
  type BackupSettings,
  BackupSettingsSchema,
  DEFAULT_BACKUP_SETTINGS,
} from '@visor/shared/backups';
import { isFolder, makePrivateFolder } from '@visor/shared/profile-files.node';
import { backupsFolder } from '@visor/shared/profile-folders.node';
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

const StateSchema = z.object({
  build: z.optional(z.string().check(z.maxLength(200))),
  last: z.optional(BackupResultSchema),
});

export type BackupState = z.infer<typeof StateSchema>;

const fileIn = (home: string, name: string) => join(backupsFolder(home), name);

export const ensureBackupsFolder = async (home: string) => {
  if (!(await isFolder(backupsFolder(home)))) await makePrivateFolder(backupsFolder(home));
};

const pendingFile = (home: string) => fileIn(home, 'pending.json');

/** A request older than this was for a restart that never came, so it no longer counts. */
const PENDING_MS = 10 * 60 * 1000;

/** The request waiting for the next start, unless it's from a restart that never came. */
export const readPending = (home: string, now: Date) => {
  const pending = readRecord(pendingFile(home), PendingSchema);
  const age = pending ? now.getTime() - Date.parse(pending.at) : -1;

  return pending && age >= 0 && age <= PENDING_MS ? pending : undefined;
};

export const writePending = async (home: string, pending: Pending) => {
  await ensureBackupsFolder(home);
  await writeRecord(pendingFile(home), pending);
};

export const clearPending = (home: string) => rm(pendingFile(home), { force: true });

export const readState = (home: string): BackupState =>
  readRecord(fileIn(home, 'state.json'), StateSchema) ?? {};

export const writeState = async (home: string, state: BackupState) => {
  await ensureBackupsFolder(home);
  await writeRecord(fileIn(home, 'state.json'), state);
};

export const readSettings = (home: string): BackupSettings =>
  readRecord(fileIn(home, 'settings.json'), BackupSettingsSchema) ?? DEFAULT_BACKUP_SETTINGS;

export const writeSettings = async (home: string, settings: BackupSettings) => {
  await ensureBackupsFolder(home);
  await writeRecord(fileIn(home, 'settings.json'), settings);
};
