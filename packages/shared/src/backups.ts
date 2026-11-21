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
