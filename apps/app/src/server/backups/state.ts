import { join } from 'node:path';

import {
  BACKUP_NAME,
  BackupResultSchema,
  type BackupSettings,
  BackupSettingsSchema,
  DEFAULT_BACKUP_SETTINGS,
} from '@visor/shared/backups';
import * as z from 'zod/mini';

import { backupsFolder, isFolder, makePrivateFolder } from './folders';
import { readRecord, writeRecord } from './records';

/** A backup or restore the running backend asked the next start to make. */
const PendingSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('backup'), at: z.iso.datetime({ offset: true }) }),
  z.object({
    action: z.literal('restore'),
    name: z.string().check(z.regex(BACKUP_NAME)),
    at: z.iso.datetime({ offset: true }),
  }),
]);

export type Pending = z.infer<typeof PendingSchema>;

/** The build the last start ran, and how its backup or restore went. */
const StateSchema = z.object({
  build: z.optional(z.string().check(z.maxLength(200))),
  last: z.optional(BackupResultSchema),
});

export type BackupState = z.infer<typeof StateSchema>;

const fileIn = (home: string, name: string) => join(backupsFolder(home), name);

const ensureFolder = async (home: string) => {
  if (!(await isFolder(backupsFolder(home)))) await makePrivateFolder(backupsFolder(home));
};

export const readPending = (home: string) =>
  readRecord(fileIn(home, 'pending.json'), PendingSchema);

export const pendingFile = (home: string) => fileIn(home, 'pending.json');

export const writePending = async (home: string, pending: Pending) => {
  await ensureFolder(home);
  await writeRecord(pendingFile(home), pending);
};

export const readState = (home: string): BackupState =>
  readRecord(fileIn(home, 'state.json'), StateSchema) ?? {};

export const writeState = async (home: string, state: BackupState) => {
  await ensureFolder(home);
  await writeRecord(fileIn(home, 'state.json'), state);
};

export const readSettings = (home: string): BackupSettings =>
  readRecord(fileIn(home, 'settings.json'), BackupSettingsSchema) ?? DEFAULT_BACKUP_SETTINGS;

export const writeSettings = async (home: string, settings: BackupSettings) => {
  await ensureFolder(home);
  await writeRecord(fileIn(home, 'settings.json'), settings);
};
