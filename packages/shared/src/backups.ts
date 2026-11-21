import * as z from 'zod/mini';

import { BUILD_COMMIT } from './build-version';

/** A backup's name: when it was made, then the build that made it when there is one. */
export const BACKUP_NAME = new RegExp(`^\\d{8}-\\d{6}(?:-${BUILD_COMMIT.source.slice(1, -1)})?$`);

/** Whether the owner asked for a backup, or Visor made one before an update. */
export const BackupMadeSchema = z.enum(['manual', 'update']);

export type BackupMade = z.infer<typeof BackupMadeSchema>;

/** What a backup says about itself, in its `backup.json`. */
export const BackupRecordSchema = z.object({
  made: BackupMadeSchema,
  /** The build that made it, like `0.1.0 (abc123def)`, when that was known. */
  build: z.optional(z.string().check(z.maxLength(200))),
  at: z.iso.datetime({ offset: true }),
});

export type BackupRecord = z.infer<typeof BackupRecordSchema>;

/** How many automatic backups a Visor keeps, at least and at most. */
export const BACKUP_KEEP = { min: 1, max: 20 } as const;

/** The owner's choices for automatic backups, kept on this machine only. */
export const BackupSettingsSchema = z.object({
  beforeUpdates: z.boolean(),
  keep: z.int().check(z.minimum(BACKUP_KEEP.min), z.maximum(BACKUP_KEEP.max)),
});

export type BackupSettings = z.infer<typeof BackupSettingsSchema>;

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = { beforeUpdates: true, keep: 3 };

/** How the last backup or restore Visor tried as it started went, or why it skipped it. */
export const BackupResultSchema = z.object({
  action: z.enum(['backup', 'restore']),
  ok: z.boolean(),
  at: z.iso.datetime({ offset: true }),
  message: z.string().check(z.maxLength(2000)),
});

export type BackupResult = z.infer<typeof BackupResultSchema>;
