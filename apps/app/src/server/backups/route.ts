import {
  BACKUP_KEEP,
  BACKUP_NAME,
  BackupRequestSchema,
  BackupSettingsSchema,
} from '@visor/shared/backups';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import { type ApiEnv, jsonBody, paramOf } from '~/lib/http/middleware.server';

import type { BackupService } from './service';

const BackupParam = z.object({ name: z.string().check(z.regex(BACKUP_NAME)) });

/** Settings, Backups: the list, backing up or restoring with a restart, and the owner's choices. */
export const createBackupRoutes = (backups: BackupService) =>
  new Hono<ApiEnv>()
    .get('/backups', async (c) => c.json(await backups.view()))
    .post(
      '/backups',
      jsonBody(BackupRequestSchema, { message: 'Refresh before backing up.' }),
      async (c) => c.json(await backups.backUp(c.req.valid('json').bootId)),
    )
    .put(
      '/backups/settings',
      jsonBody(BackupSettingsSchema, {
        message: `Say whether to back up before updates, and keep ${BACKUP_KEEP.min} to ${BACKUP_KEEP.max}.`,
      }),
      async (c) => c.json(await backups.setSettings(c.req.valid('json'))),
    )
    .post(
      '/backups/:name/restore',
      paramOf(BackupParam),
      jsonBody(BackupRequestSchema, { message: 'Refresh before restoring.' }),
      async (c) =>
        c.json(await backups.restore(c.req.valid('param').name, c.req.valid('json').bootId)),
    )
    .delete('/backups/:name', paramOf(BackupParam), async (c) =>
      c.json(await backups.remove(c.req.valid('param').name)),
    );

export type BackupsApp = ReturnType<typeof createBackupRoutes>;
