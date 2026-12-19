import * as z from 'zod/mini';

import { BUILD_COMMIT_PATTERN } from '../build/build-version';
import { BackendStatusSchema } from '../link/link';
import { STAMP_PATTERN } from './profile-layout';

export const BACKUP_NAME = new RegExp(`^${STAMP_PATTERN}(?:-${BUILD_COMMIT_PATTERN})?$`);

export const BackupMadeSchema = z.enum(['manual', 'update', 'upgrade']);

export type BackupMade = z.infer<typeof BackupMadeSchema>;

export const BackupRecordSchema = z.object({
  made: BackupMadeSchema,
  build: z.optional(z.string().check(z.maxLength(200))),
  at: z.iso.datetime({ offset: true }),
  /** Bytes it held when it was made; cloned files share space, so the disk spends less. */
  size: z.optional(z.number().check(z.nonnegative())),
});

export type BackupRecord = z.infer<typeof BackupRecordSchema>;

export const BACKUP_KEEP = { min: 1, max: 20 } as const;

export const BackupSettingsSchema = z.object({
  beforeUpdates: z.boolean(),
  keep: z.int().check(z.minimum(BACKUP_KEEP.min), z.maximum(BACKUP_KEEP.max)),
});

export type BackupSettings = z.infer<typeof BackupSettingsSchema>;

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = { beforeUpdates: true, keep: 3 };

export const BACKUP_RESTART_WAIT_MS = 5 * 60_000;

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
    missedUpgradeBackup: z.optional(BackupResultSchema),
    build: z.optional(z.string()),
  },
);

export type BackupsView = z.infer<typeof BackupsViewSchema>;

/** A backup or restore names the backend the owner saw, so a stale page can't restart another. */
export const BackupRequestSchema = z.object({ bootId: z.string().check(z.maxLength(100)) });
