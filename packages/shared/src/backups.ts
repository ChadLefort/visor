import * as z from 'zod/mini';

import { BUILD_COMMIT_PATTERN } from './build-version';
import { BackendStatusSchema } from './link';
import { STAMP_PATTERN } from './profile-layout';

/** A backup's name: when it was made, then the build that made it when there is one. */
export const BACKUP_NAME = new RegExp(`^${STAMP_PATTERN}(?:-${BUILD_COMMIT_PATTERN})?$`);

/** Whether the owner asked for a backup, or Visor made one before an update. */
export const BackupMadeSchema = z.enum(['manual', 'update']);

export type BackupMade = z.infer<typeof BackupMadeSchema>;

/** What a backup says about itself, in its `backup.json`. */
export const BackupRecordSchema = z.object({
  made: BackupMadeSchema,
  /** The build that made it, like `0.1.0 (abc123def)`, when that was known. */
  build: z.optional(z.string().check(z.maxLength(200))),
  at: z.iso.datetime({ offset: true }),
  /** Bytes it held when it was made; cloned files share space, so the disk spends less. */
  size: z.optional(z.number().check(z.nonnegative())),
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
  outcome: z.enum(['done', 'skipped', 'failed']),
  at: z.iso.datetime({ offset: true }),
  message: z.string().check(z.maxLength(2000)),
});

export type BackupResult = z.infer<typeof BackupResultSchema>;

export const BackupSchema = z.extend(BackupRecordSchema, {
  name: z.string().check(z.regex(BACKUP_NAME)),
  size: z.number(),
});

export type Backup = z.infer<typeof BackupSchema>;

/** Settings, Backups: what there is, the owner's choices, and how the last start's try went. */
export const BackupsViewSchema = z.extend(
  z.extend(
    BackupSettingsSchema,
    z.pick(BackendStatusSchema, { bootId: true, restarting: true, error: true }).shape,
  ),
  {
    /** Only a backend that can restart itself makes and restores backups. */
    available: z.boolean(),
    backups: z.array(BackupSchema),
    last: z.optional(BackupResultSchema),
    /** The build running now, like `0.1.0 (abc123def)`. */
    build: z.optional(z.string()),
  },
);

export type BackupsView = z.infer<typeof BackupsViewSchema>;

/** A backup or restore names the backend the owner saw, so a stale page can't restart another. */
export const BackupRequestSchema = z.object({ bootId: z.string().check(z.maxLength(100)) });
